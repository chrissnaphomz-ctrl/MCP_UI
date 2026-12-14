import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { money, type PropertyPage } from "../data/property";
import { parcelForProperty, parcelsForNearbyProperties } from "../data/parcels";
import type { NavigationRoute } from "../navigation/service";

/**
 * Google photorealistic 3D, used as the map background. Loaded the same way the Snaphomz
 * neighborhood site loads it: the Maps JavaScript API with the maps3d library, one script per page.
 */
const KEY = (import.meta.env.VITE_GOOGLE_MAPS_KEY as string | undefined) ?? "";
export const google3dAvailable = Boolean(KEY);

type Maps3DLib = {
  Map3DElement: new (options: Record<string, unknown>) => Map3D;
  MapMode: Record<string, string>;
  Polyline3DElement?: new (options: Record<string, unknown>) => HTMLElement;
  Marker3DElement?: new (options: Record<string, unknown>) => HTMLElement;
  AltitudeMode?: Record<string, string>;
};

type Map3D = HTMLElement & {
  center: { lat: number; lng: number; altitude: number };
  range: number;
  tilt: number;
  heading: number;
  flyCameraAround(options: {
    camera: OrbitCamera;
    durationMillis: number;
    repeatCount: number;
  }): void | Promise<void>;
  flyCameraTo(options: {
    endCamera: OrbitCamera;
    durationMillis: number;
  }): void | Promise<void>;
  stopCameraAnimation(): void;
};

declare global {
  interface Window {
    google?: { maps: { importLibrary: (name: string) => Promise<unknown> } };
    __mcpGmapsReady?: () => void;
    __mcpMaps3d?: Promise<Maps3DLib>;
  }
}

let loading: Promise<Maps3DLib> | null = null;

export function loadMaps3d(): Promise<Maps3DLib> {
  // One script per page, shared across hot reloads and reopenings.
  const existing = window.__mcpMaps3d;
  if (existing) return existing;
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const params = new URLSearchParams({
        key: KEY,
        v: "weekly",
        libraries: "maps3d",
        loading: "async",
        callback: "__mcpGmapsReady",
      });
      window.__mcpGmapsReady = () => {
        if (!window.google) return reject(new Error("Google Maps did not initialise"));
        window.google.maps
          .importLibrary("maps3d")
          .then((lib) => resolve(lib as Maps3DLib), reject);
      };
      const script = document.createElement("script");
      script.src = `https://maps.googleapis.com/maps/api/js?${params}`;
      script.async = true;
      script.onerror = () => reject(new Error("Google Maps failed to load"));
      document.head.append(script);
    });
    window.__mcpMaps3d = loading;
    loading.catch(() => {
      loading = null;
      window.__mcpMaps3d = undefined;
    });
  }
  return loading;
}

/** The starting shot: the whole block around the house. */
const OVERVIEW = { tilt: 58, range: 420 };
/** Opening shot: close enough to identify the selected home without orbiting yet. */
const OPENING = { tilt: 58, range: 225 };
/** Fly around zooms in to this close, then circles the house. */
const CLOSE = { tilt: 62, range: 190 };
const MIN_RANGE = 60;
const MAX_RANGE = 900;

export type PhotoHandle = {
  /** Zoom in on the house, then circle it. */
  flyAround(): void;
  /** Stop circling and hold the current view. */
  stop(): void;
  /** Turn the view by degrees (negative = left). */
  rotate(deg: number): void;
  /** Zoom by a factor: below 1 zooms in, above 1 zooms out. */
  zoom(factor: number): void;
  /** Back to the overview of the block. */
  reset(): void;
};

type Target = { heading: number; tilt: number; range: number };
type Camera = Target & { center: { lat: number; lng: number; altitude: number } };
type OrbitCamera = Camera & { altitudeMode: "RELATIVE_TO_GROUND" };

/**
 * Camera altitude is metres above sea level and the record has no elevation, so it comes
 * from VITE_GROUND_ELEVATION_M (Austin sits around 150–250 m). Being a little high only
 * changes the framing; being low puts the camera under the ground mesh.
 */
const GROUND_ELEVATION =
  Number(import.meta.env.VITE_GROUND_ELEVATION_M ?? 200) || 200;
const FALLBACK_CENTER: [number, number] = [-97.89, 30.18];

/**
 * Always set the center together with the lens values. Google 3D may update its
 * terrain-relative center while the first mesh is loading; changing only range,
 * tilt and heading after that can leave the camera looking at a nearby tree.
 */
const applyCamera = (map: Map3D, camera: Camera) => {
  map.center = { ...camera.center };
  map.heading = camera.heading;
  map.tilt = camera.tilt;
  map.range = camera.range;
};

const norm = (degrees: number) => ((degrees % 360) + 360) % 360;
const shortest = (from: number, to: number) => ((to - from + 540) % 360) - 180;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

type Props = {
  ref?: Ref<PhotoHandle>;
  page: PropertyPage;
  navigationRoute: NavigationRoute | null;
  onOrbitChange(active: boolean): void;
  onError(message: string): void;
};

/** Full-bleed photoreal background. The listing panel and controls sit above it. */
export function Google3D({ ref, page, navigationRoute, onOrbitChange, onError }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [lng, lat] = page.lonLat ?? FALLBACK_CENTER;
  const homeCenter = () => ({ lat, lng, altitude: GROUND_ELEVATION });
  const overviewCamera = (): Camera => ({
    center: homeCenter(),
    heading: 0,
    tilt: OVERVIEW.tilt,
    range: OVERVIEW.range,
  });
  const openingCamera = (): Camera => ({
    center: homeCenter(),
    heading: 0,
    tilt: OPENING.tilt,
    range: OPENING.range,
  });
  const map3d = useRef<Map3D | null>(null);
  const maps3dLib = useRef<Maps3DLib | null>(null);
  const routeElements = useRef<HTMLElement[]>([]);
  const routeNow = useRef(navigationRoute);
  routeNow.current = navigationRoute;
  const [ready, setReady] = useState(false);
  const callbacks = useRef({ onOrbitChange, onError });
  callbacks.current = { onOrbitChange, onError };

  // The camera's goal. While `target` is set, one loop eases the live camera toward it.
  const target = useRef<Target | null>(null);
  const orbiting = useRef(false);
  const frame = useRef(0);
  const initialViewReady = useRef(false);

  const setOrbit = (on: boolean) => {
    if (orbiting.current === on) return;
    orbiting.current = on;
    callbacks.current.onOrbitChange(on);
  };

  const snapshot = (): Target => {
    const m = map3d.current;
    if (!m) return { heading: 0, tilt: OVERVIEW.tilt, range: OVERVIEW.range };
    return { heading: m.heading, tilt: m.tilt, range: m.range };
  };

  const tick = () => {
    const m = map3d.current;
    const t = target.current;
    if (!m || !t) {
      frame.current = 0;
      return;
    }
    m.heading = norm(m.heading + shortest(m.heading, t.heading) * 0.15);
    m.tilt += (t.tilt - m.tilt) * 0.08;
    m.range += (t.range - m.range) * 0.08;

    const arrived =
      Math.abs(shortest(m.heading, t.heading)) < 0.2 &&
      Math.abs(t.tilt - m.tilt) < 0.2 &&
      Math.abs(t.range - m.range) < 1;
    if (arrived) {
      m.heading = t.heading;
      m.tilt = t.tilt;
      m.range = t.range;
      target.current = null;
      frame.current = 0;
      return;
    }
    frame.current = requestAnimationFrame(tick);
  };

  const kick = () => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(tick);
  };

  const current = (): Target => target.current ?? snapshot();

  // Set once the view is built; these read refs only, so they are safe to keep across renders.
  const flyAround = () => {
    const m = map3d.current;
    if (!m) return;
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    target.current = null;
    setOrbit(true);
    // Use Google's camera path so the selected property remains the fixed pivot.
    // One revolution takes 30 seconds and repeats until the visitor stops it.
    const orbitCamera: OrbitCamera = {
      // The native animation defaults to ABSOLUTE altitude. Austin's ground is
      // higher than the old hard-coded 200 m estimate, which sent the target
      // under the terrain and produced an empty blue view. Zero metres relative
      // to ground keeps the property itself at the orbit's center.
      center: { lat, lng, altitude: 0 },
      altitudeMode: "RELATIVE_TO_GROUND",
      heading: m.heading,
      tilt: CLOSE.tilt,
      range: CLOSE.range,
    };
    void Promise.resolve(
      m.flyCameraAround({
        camera: orbitCamera,
        durationMillis: 30_000,
        // Effectively continuous, while staying finite for renderer versions
        // that do not safely clone Number.POSITIVE_INFINITY.
        repeatCount: 1_000,
      }),
    ).catch((error: unknown) => {
      console.error("[Google 3D] orbit failed:", error);
      setOrbit(false);
      applyCamera(m, overviewCamera());
    });
  };

  const hold = () => {
    setOrbit(false);
    map3d.current?.stopCameraAnimation();
    // Hand control straight back to Google 3D. Keeping an easing target here
    // fights the native pointer/wheel gesture and pulls the camera back to the
    // position captured at pointerdown.
    target.current = null;
    cancelAnimationFrame(frame.current);
    frame.current = 0;
  };

  const rotate = (deg: number) => {
    const base = current();
    setOrbit(false);
    target.current = { ...base, heading: norm(base.heading + deg) };
    kick();
  };

  const zoom = (factor: number) => {
    const base = current();
    target.current = { ...base, range: clamp(base.range * factor, MIN_RANGE, MAX_RANGE) };
    kick();
  };

  const reset = () => {
    setOrbit(false);
    const m = map3d.current;
    if (!m) return;
    m.center = homeCenter();
    target.current = { heading: 0, tilt: OVERVIEW.tilt, range: OVERVIEW.range };
    kick();
  };

  const drawNavigationRoute = (route: NavigationRoute | null) => {
    for (const element of routeElements.current) element.remove();
    routeElements.current = [];
    const m = map3d.current;
    const lib = maps3dLib.current;
    if (!route || !m || !lib?.Polyline3DElement || route.path.length < 2) return;

    hold();
    const AltitudeMode = lib.AltitudeMode ?? {};
    const onGround = AltitudeMode.RELATIVE_TO_GROUND ?? "RELATIVE_TO_GROUND";
    const routeLine = new lib.Polyline3DElement({
      path: route.path.map(([routeLng, routeLat]) => ({ lat: routeLat, lng: routeLng, altitude: 2.5 })),
      strokeColor: "#3b82f6",
      strokeWidth: 10,
      outerColor: "#071426cc",
      outerWidth: 0.45,
      altitudeMode: onGround,
      drawsOccludedSegments: true,
    });
    m.append(routeLine);
    routeElements.current = [routeLine];

    const middle = route.path[Math.floor(route.path.length / 2)] ?? route.destination.lonLat;
    const routeRange = Math.max(450, Math.min(6_000, route.distanceMiles * 1_609.344 * 0.68));
    void Promise.resolve(m.flyCameraTo({
      endCamera: {
        center: { lat: middle[1], lng: middle[0], altitude: 0 },
        altitudeMode: "RELATIVE_TO_GROUND",
        heading: m.heading,
        tilt: 52,
        range: routeRange,
      },
      durationMillis: 1_200,
    })).catch((error: unknown) => console.error("[Google 3D] route framing failed:", error));
  };

  useImperativeHandle(ref, () => ({ flyAround, stop: hold, rotate, zoom, reset }));

  const finishInitialView = () => {
    if (initialViewReady.current) return;
    initialViewReady.current = true;
    setReady(true);
  };

  // Build the photoreal element once.
  useEffect(() => {
    let alive = true;
    const parcel = parcelForProperty(page);
    const nearbyParcelBoundaries = parcelsForNearbyProperties(page);
    loadMaps3d()
      .then(async (lib) => {
        if (!alive || !host.current) return;
        const initialCamera = openingCamera();
        const m = new lib.Map3DElement({
          ...initialCamera,
          mode: lib.MapMode.HYBRID,
          defaultUIHidden: true,
          gestureHandling: "GREEDY",
        });
        m.style.position = "absolute";
        m.style.inset = "0";
        m.style.width = "100%";
        m.style.height = "100%";
        host.current.append(m);
        map3d.current = m;
        maps3dLib.current = lib;

        // Listen before importing/creating overlays. On a warm cache the map can
        // become steady while the marker library is still loading.
        let initialViewConfirmed = false;
        const confirmInitialView = (event: Event) => {
          if (!(event as Event & { isSteady?: boolean }).isSteady) return;
          if (!initialViewConfirmed) {
            initialViewConfirmed = true;
            applyCamera(m, openingCamera());
            return;
          }
          if (alive) finishInitialView();
        };
        m.addEventListener("gmp-steadychange", confirmInitialView);

        // Also apply after insertion. This covers renderer versions that alter
        // the terrain-relative center between construction and connection.
        requestAnimationFrame(() => {
          if (alive && map3d.current === m) applyCamera(m, openingCamera());
        });

        // The subject's outline and price, drawn on the photoreal mesh.
        const AltitudeMode = lib.AltitudeMode ?? {};
        const onMesh = AltitudeMode.RELATIVE_TO_MESH ?? AltitudeMode.CLAMP_TO_GROUND;
        const [subject, nearbyParcels] = await Promise.all([parcel, nearbyParcelBoundaries]);
        if (!alive || map3d.current !== m) return;
        if (lib.Polyline3DElement) {
          const Line = lib.Polyline3DElement;
          const outlines = [
            ...(subject ? [{ feature: subject, color: "#dcf763", width: 6 }] : []),
            ...nearbyParcels.map((feature) => ({ feature, color: "#45d6e8", width: 4 })),
          ];
          for (const { feature, color, width } of outlines) {
            // Polygon: coordinates = [ring, ...]; MultiPolygon: coordinates = [[ring, ...], ...].
            const geometry = feature.geometry as { type: string; coordinates: number[][][] | number[][][][] };
            const coords = geometry.coordinates;
            const polygons = geometry.type === "Polygon" ? [coords as number[][][]] : (coords as number[][][][]);
            for (const polygon of polygons) {
              for (const ring of polygon) {
                m.append(
                  new Line({
                    path: ring.map(([lng2, lat2]) => ({ lat: lat2, lng: lng2, altitude: 1.5 })),
                    strokeColor: color,
                    strokeWidth: width,
                    outerColor: "#00000090",
                    outerWidth: 0.35,
                    altitudeMode: onMesh,
                    drawsOccludedSegments: false,
                  }),
                );
              }
            }
          }
        }
        if (lib.Marker3DElement) {
          const markerLib = (await window.google!.maps.importLibrary("marker")) as {
            PinElement: new (options: Record<string, unknown>) => HTMLElement;
          };
          if (!alive || map3d.current !== m) return;
          const pin = new markerLib.PinElement({
            background: "#dcf763",
            borderColor: "#0b1220",
            glyphColor: "#0b1220",
            scale: 1.7,
          });
          const marker = new lib.Marker3DElement({
            title: `${page.address.line ?? "This home"} — ${money(page.askingPrice)}`,
            position: { lat, lng, altitude: 4 },
            altitudeMode: onMesh,
            extruded: true,
            sizePreserved: true,
          });
          marker.append(pin);
          m.append(marker);

          // Nearby active listings use cyan, smaller pins so they are clearly
          // discoverable without competing with the lime selected property.
          for (const home of page.nearby) {
            const [homeLng, homeLat] = home.lonLat;
            const nearbyPin = new markerLib.PinElement({
              background: "#45d6e8",
              borderColor: "#0b1220",
              glyphColor: "#0b1220",
              scale: 0.9,
            });
            const nearbyMarker = new lib.Marker3DElement!({
              title: `${home.address} — ${money(home.listPrice)}`,
              position: { lat: homeLat, lng: homeLng, altitude: 0 },
              altitudeMode: onMesh,
              extruded: true,
              sizePreserved: true,
            });
            nearbyMarker.append(nearbyPin);
            m.append(nearbyMarker);
          }
        }

        drawNavigationRoute(routeNow.current);

        // Dragging or scrolling the view takes it back from the orbit and holds where the visitor put it.
        m.addEventListener("pointerdown", hold);
        m.addEventListener("wheel", hold, { passive: true });

        // A slow network (or an API version without steadychange) still gets a
        // deterministic view rather than exposing the renderer's transient one.
        setTimeout(() => {
          if (!alive || map3d.current !== m) return;
          if (!initialViewConfirmed) applyCamera(m, openingCamera());
          finishInitialView();
        }, 5000);
      })
      .catch((reason: unknown) => {
        if (!alive) return;
        console.error("[Google 3D] could not start:", reason);
        callbacks.current.onError(reason instanceof Error ? reason.message : String(reason));
      });

    return () => {
      alive = false;
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      target.current = null;
      orbiting.current = false;
      for (const element of routeElements.current) element.remove();
      routeElements.current = [];
      maps3dLib.current = null;
      map3d.current?.remove();
      map3d.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    drawNavigationRoute(navigationRoute);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigationRoute]);

  return (
    <div className="g3d-bg" aria-label="Photorealistic 3D view">
      <div className="g3d-stage" ref={host} />
      {!ready && (
        <div className="g3d-loading">
          <span className="spinner" />
          <p>Loading photoreal 3D…</p>
        </div>
      )}
    </div>
  );
}
