import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
import maplibregl, { type GeoJSONSource, type Map as MapInstance, type Marker } from "maplibre-gl";
import type { Feature, FeatureCollection, Geometry, Point } from "geojson";
import "maplibre-gl/dist/maplibre-gl.css";
import { money, type PropertyPage } from "../data/property";
import {
  escapeHtml,
  parcelForAddress,
  parcelForProperty,
  parcelsForNearbyProperties,
  type ParcelProps,
} from "../data/parcels";
import { aerialStyle, ROAD_STYLE_URL } from "./style";
import type { NavigationRoute } from "../navigation/service";

export type MapHandle = {
  flyAround(): void;
  stopOrbit(): void;
  flyTo(lonLat: [number, number], zoom?: number): void;
  fitParcel(): void;
  rotate(deg: number): void;
  zoom(factor: number): void;
};

type Props = {
  ref?: Ref<MapHandle>;
  page: PropertyPage;
  mode: "aerial" | "road";
  flat: boolean;
  showValues: boolean;
  navigationRoute: NavigationRoute | null;
  onOrbitChange(active: boolean): void;
};

const ORBIT_SPEED = 15; // degrees per second
/** Fly around zooms in on the house this close, then circles it. */
const ORBIT_ZOOM = 19.1;
const ORBIT_PITCH = 60;
const ZOOM_IN_MS = 1600;
/** Used only when the record has no coordinates: central Austin. */
const FALLBACK_CENTER: [number, number] = [-97.89, 30.18];

function panelPadding(): { left: number; right: number; top: number; bottom: number } {
  const wide = window.innerWidth >= 900;
  return wide
    ? { left: Math.min(648, Math.round(window.innerWidth * 0.42)), right: 32, top: 88, bottom: 32 }
    : { left: 8, right: 8, top: 76, bottom: Math.round(window.innerHeight * 0.52) };
}

function fitNavigationRoute(instance: MapInstance, route: NavigationRoute) {
  const first = route.path[0];
  if (!first) return;
  const bounds = new maplibregl.LngLatBounds(first, first);
  for (const point of route.path) bounds.extend(point);
  instance.fitBounds(bounds, { padding: panelPadding(), maxZoom: 16.5, duration: 1200 });
}

export function MapScene({ ref, page, mode, flat, showValues, navigationRoute, onOrbitChange }: Props) {
  const holder = useRef<HTMLDivElement>(null);
  const map = useRef<MapInstance | null>(null);
  const chips = useRef<Marker[]>([]);
  const orbit = useRef<{ raf: number; started: number } | null>(null);
  const callbacks = useRef({ onOrbitChange });
  callbacks.current = { onOrbitChange };
  const ready = useRef(false);
  const flatNow = useRef(flat);
  flatNow.current = flat;
  const navigationNow = useRef(navigationRoute);
  navigationNow.current = navigationRoute;

  const center = page.lonLat ?? FALLBACK_CENTER;
  const subject = useRef<Feature<Geometry, ParcelProps> | null>(parcelForAddress(page.address.line));
  const nearbyParcels = useRef<Array<Feature<Geometry, ParcelProps>>>([]);
  const HOME = { center, zoom: 17.55, pitch: 57, bearing: 0 };

  const drawOverlays = (instance: MapInstance) => {
    const selectedParcel = subject.current;
    if (selectedParcel && !instance.getSource("subject-parcel")) {
      instance.addSource("subject-parcel", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [selectedParcel] },
      });
      instance.addLayer({
        id: "parcel-subject-fill",
        type: "fill",
        source: "subject-parcel",
        paint: { "fill-color": "#dcf763", "fill-opacity": 0.24 },
      });
      // A broad dark casing keeps the selected lot readable over both imagery and roads.
      instance.addLayer({
        id: "parcel-subject-halo",
        type: "line",
        source: "subject-parcel",
        paint: { "line-color": "#0b1220", "line-width": 7, "line-opacity": 0.72 },
      });
      instance.addLayer({
        id: "parcel-subject-line",
        type: "line",
        source: "subject-parcel",
        paint: { "line-color": "#dcf763", "line-width": 3.5, "line-opacity": 1 },
      });
    }

    if (nearbyParcels.current.length > 0 && !instance.getSource("nearby-parcels")) {
      instance.addSource("nearby-parcels", {
        type: "geojson",
        data: { type: "FeatureCollection", features: nearbyParcels.current },
      });
      instance.addLayer({
        id: "nearby-parcel-fill",
        type: "fill",
        source: "nearby-parcels",
        paint: { "fill-color": "#45d6e8", "fill-opacity": 0.15 },
      });
      instance.addLayer({
        id: "nearby-parcel-halo",
        type: "line",
        source: "nearby-parcels",
        paint: { "line-color": "#0b1220", "line-width": 5, "line-opacity": 0.65 },
      });
      instance.addLayer({
        id: "nearby-parcel-line",
        type: "line",
        source: "nearby-parcels",
        paint: { "line-color": "#45d6e8", "line-width": 2.75, "line-opacity": 1 },
      });
    }

    if (page.nearby.length > 0 && !instance.getSource("nearby-homes")) {
      const nearby: FeatureCollection<Point, { listingId: number }> = {
        type: "FeatureCollection",
        features: page.nearby.map((home) => ({
          type: "Feature",
          properties: { listingId: home.listingId },
          geometry: { type: "Point", coordinates: home.lonLat },
        })),
      };
      instance.addSource("nearby-homes", { type: "geojson", data: nearby });
      instance.addLayer({
        id: "nearby-home-halos",
        type: "circle",
        source: "nearby-homes",
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 15, 10, 19, 19],
          "circle-color": "#45d6e8",
          "circle-opacity": 0.16,
          "circle-blur": 0.25,
        },
      });
      instance.addLayer({
        id: "nearby-home-dots",
        type: "circle",
        source: "nearby-homes",
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 15, 4, 19, 7],
          "circle-color": "#45d6e8",
          "circle-stroke-color": "#0b1220",
          "circle-stroke-width": 2,
        },
      });
    }

    const route = navigationNow.current;
    if (route && !instance.getSource("navigation-route")) {
      instance.addSource("navigation-route", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: [
            { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: route.path } },
            { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: route.destination.lonLat } },
          ],
        },
      });
      instance.addLayer({
        id: "navigation-route-halo",
        type: "line",
        source: "navigation-route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#071426", "line-width": 10, "line-opacity": 0.8 },
      });
      instance.addLayer({
        id: "navigation-route-line",
        type: "line",
        source: "navigation-route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#3b82f6", "line-width": 6, "line-opacity": 1 },
      });
      instance.addLayer({
        id: "navigation-destination",
        type: "circle",
        source: "navigation-route",
        filter: ["==", ["geometry-type"], "Point"],
        paint: { "circle-radius": 7, "circle-color": "#3b82f6", "circle-stroke-color": "#ffffff", "circle-stroke-width": 3 },
      });
    }
  };

  const stopOrbit = () => {
    const running = orbit.current;
    if (!running) return;
    cancelAnimationFrame(running.raf);
    orbit.current = null;
    callbacks.current.onOrbitChange(false);
  };

  const startOrbit = () => {
    const instance = map.current;
    if (!instance || orbit.current) return;
    // Zoom in on the house first; the circling starts once the zoom has landed.
    instance.easeTo({ center: HOME.center, zoom: ORBIT_ZOOM, pitch: ORBIT_PITCH, bearing: HOME.bearing, padding: panelPadding(), duration: ZOOM_IN_MS });
    const running = { started: performance.now() + ZOOM_IN_MS, raf: 0 };
    orbit.current = running;
    callbacks.current.onOrbitChange(true);
    const spin = (now: number) => {
      if (orbit.current !== running) return;
      if (now < running.started) {
        running.raf = requestAnimationFrame(spin);
        return;
      }
      const t = (now - running.started) / 1000;
      instance.jumpTo({
        center: HOME.center,
        bearing: (HOME.bearing + t * ORBIT_SPEED) % 360,
        zoom: ORBIT_ZOOM,
        pitch: ORBIT_PITCH,
      });
      running.raf = requestAnimationFrame(spin);
    };
    running.raf = requestAnimationFrame(spin);
  };

  const rotate = (deg: number) => {
    stopOrbit();
    const instance = map.current;
    instance?.easeTo({ bearing: instance.getBearing() + deg, duration: 500 });
  };

  /** Below 1 zooms in, above 1 zooms out. */
  const zoomBy = (factor: number) => {
    stopOrbit();
    const instance = map.current;
    instance?.easeTo({ zoom: instance.getZoom() - Math.log2(factor), duration: 400 });
  };

  const flyTo = (lonLat: [number, number], zoom = 18) => {
    stopOrbit();
    map.current?.easeTo({ center: lonLat, zoom, pitch: flatNow.current ? 0 : 52, duration: 1200 });
  };

  const fitParcel = () => {
    stopOrbit();
    map.current?.easeTo({ ...HOME, padding: panelPadding(), duration: 1000 });
  };

  useImperativeHandle(ref, () => ({ flyAround: startOrbit, stopOrbit, flyTo, fitParcel, rotate, zoom: zoomBy }));

  // Build the map once.
  useEffect(() => {
    if (!holder.current) return;
    let alive = true;
    const instance = new maplibregl.Map({
      container: holder.current,
      style: mode === "road" ? ROAD_STYLE_URL : aerialStyle(),
      center: HOME.center,
      zoom: 16.3,
      pitch: HOME.pitch,
      bearing: HOME.bearing,
      maxPitch: 85,
      minZoom: 13,
      maxZoom: 20,
      attributionControl: { compact: true },
    });
    map.current = instance;
    void parcelForProperty(page).then((feature) => {
      if (!alive || !feature || map.current !== instance) return;
      subject.current = feature;
      if (instance.isStyleLoaded()) drawOverlays(instance);
    });
    void parcelsForNearbyProperties(page).then((features) => {
      if (!alive || map.current !== instance) return;
      nearbyParcels.current = features;
      if (instance.isStyleLoaded()) drawOverlays(instance);
    });
    instance.setPadding(panelPadding());
    instance.on("style.load", () => drawOverlays(instance));
    instance.on("styledata", () => {
      if (!ready.current) return;
      drawOverlays(instance);
    });
    instance.on("load", () => {
      ready.current = true;

      chips.current = page.nearby.map((home) => {
        const element = document.createElement("div");
        element.className = "chip chip--nearby";
        const bedBath = [home.beds ? `${home.beds} bd` : null, home.baths ? `${home.baths} ba` : null]
          .filter(Boolean)
          .join(" · ");
        const facts = [bedBath, home.sqft ? `${home.sqft.toLocaleString()} sqft` : null]
          .filter(Boolean)
          .join(" · ");
        element.innerHTML = `<span class="chip-price">${money(home.listPrice, true)}</span><span class="chip-body"><span class="chip-address">${escapeHtml(home.address)}</span><span class="chip-facts">${escapeHtml(facts)}</span></span>`;
        element.addEventListener("click", (event) => {
          event.stopPropagation();
          flyTo(home.lonLat, Math.max(instance.getZoom(), 18.1));
        });
        return new maplibregl.Marker({ element, anchor: "bottom", offset: [0, -4] })
          .setLngLat(home.lonLat)
          .addTo(instance);
      });

      const subjectElement = document.createElement("div");
      subjectElement.className = "chip chip--subject";
      const p = page.stats;
      const facts = [
        p.beds ? `${p.beds} bd` : null,
        p.baths ? `${p.baths} ba` : null,
        p.sqft ? `${p.sqft.toLocaleString()} sqft` : null,
      ]
        .filter(Boolean)
        .join(" · ");
      subjectElement.innerHTML = `<span class="chip-price">${money(page.askingPrice, true)}</span><span class="chip-body"><span class="chip-address">${escapeHtml(page.address.line ?? "This home")}</span><span class="chip-facts">${escapeHtml(facts)}</span></span>`;
      subjectElement.addEventListener("click", (event) => {
        event.stopPropagation();
        fitParcel();
      });
      chips.current.push(
        new maplibregl.Marker({ element: subjectElement, anchor: "bottom", offset: [0, -6] })
          .setLngLat(HOME.center)
          .addTo(instance),
      );

      // A drag or a wheel means the visitor wants the camera back.
      const interrupt = () => stopOrbit();
      instance.on("dragstart", interrupt);
      instance.on("wheel", interrupt);
      instance.on("touchstart", interrupt);

      const initialRoute = navigationNow.current;
      if (initialRoute) fitNavigationRoute(instance, initialRoute);
      else {
        // Open directly on the chosen home. Orbiting remains an explicit action,
        // so the selected marker is easy to identify before the camera moves.
        instance.easeTo({
          center: HOME.center,
          zoom: ORBIT_ZOOM,
          pitch: ORBIT_PITCH,
          bearing: HOME.bearing,
          padding: panelPadding(),
          duration: ZOOM_IN_MS,
        });
      }
    });

    const onResize = () => instance.setPadding(panelPadding());
    window.addEventListener("resize", onResize);

    return () => {
      alive = false;
      window.removeEventListener("resize", onResize);
      stopOrbit();
      instance.remove();
      map.current = null;
      ready.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Road base swaps the whole style; the overlays are redrawn by the styledata handler.
  useEffect(() => {
    const instance = map.current;
    if (!instance || !ready.current) return;
    if (mode === "road") instance.setStyle(ROAD_STYLE_URL);
    else instance.setStyle(aerialStyle());
  }, [mode]);

  // 3D on/off.
  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    instance.easeTo({ pitch: flat ? 0 : HOME.pitch, duration: 700 });
  }, [flat]);

  useEffect(() => {
    for (const marker of chips.current) marker.getElement().style.display = showValues ? "" : "none";
  }, [showValues]);

  useEffect(() => {
    const instance = map.current;
    if (!instance || !ready.current) return;
    const route = navigationRoute;
    const source = instance.getSource("navigation-route") as GeoJSONSource | undefined;
    if (!route) {
      source?.setData({ type: "FeatureCollection", features: [] });
      return;
    }
    stopOrbit();
    if (!source) drawOverlays(instance);
    else {
      source.setData({
        type: "FeatureCollection",
        features: [
          { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: route.path } },
          { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: route.destination.lonLat } },
        ],
      });
    }
    fitNavigationRoute(instance, route);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigationRoute]);

  return <div className="map" ref={holder} />;
}
