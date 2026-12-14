import { useEffect, useRef, useState } from "react";
import { MapScene, type MapHandle } from "./map/MapScene";
import { Google3D, google3dAvailable, type PhotoHandle } from "./map/Google3D";
import { ListingPanel } from "./components/ListingPanel";
import { StreetView } from "./panorama/StreetView";
import { fullAddress, loadPropertyPage, PageError, type PropertyPage } from "./data/property";
import { NavigationSearch } from "./navigation/NavigationSearch";
import type { NavigationRoute } from "./navigation/service";

type Camera = {
  flyAround(): void;
  stop(): void;
  rotate(deg: number): void;
  zoom(factor: number): void;
  reset(): void;
};

type Load =
  | { status: "loading" }
  | { status: "ready"; page: PropertyPage }
  | { status: "error"; message: string; detail: string };

/**
 * One property, one page. The `?listing=` in the URL is the record — the same link the MCP
 * tool result carries — and everything below it is fetched from the integration server.
 */
export function App() {
  const [load, setLoad] = useState<Load>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    loadPropertyPage(window.location.search, controller.signal)
      .then((page) => {
        setLoad({ status: "ready", page });
        document.title = `${fullAddress(page)} — Snaphomz`;
      })
      .catch((error: unknown) => {
        if ((error as Error).name === "AbortError") return;
        const pageError = error instanceof PageError ? error : null;
        setLoad({
          status: "error",
          message: pageError?.message ?? (error instanceof Error ? error.message : String(error)),
          detail: pageError?.status ? `HTTP ${pageError.status}` : "no response",
        });
      });
    return () => controller.abort();
  }, []);

  if (load.status === "loading") return <Splash />;
  if (load.status === "error") {
    return (
      <Splash>
        <h1>This page could not load its record.</h1>
        <p className="splash-message">{load.message}</p>
        <p className="splash-hint">
          The page renders live MLS data, so it needs the integration server running:{" "}
          <code>cd mcp_integration &amp;&amp; npm run demo</code>. Nothing is shown rather than a
          made-up property.
        </p>
        <button className="splash-retry" onClick={() => window.location.reload()}>
          Try again
        </button>
        <span className="splash-detail">{load.detail}</span>
      </Splash>
    );
  }

  return <PropertyView page={load.page} />;
}

function Splash({ children }: { children?: React.ReactNode }) {
  return (
    <div className="app splash">
      <div className="splash-card">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          Snaphomz
        </div>
        {children ?? (
          <>
            <span className="spinner" />
            <p className="splash-message">Loading the listing, photos and county records…</p>
          </>
        )}
      </div>
    </div>
  );
}

function PropertyView({ page }: { page: PropertyPage }) {
  const map = useRef<MapHandle>(null);
  const photo = useRef<PhotoHandle>(null);
  const [mode, setMode] = useState<"aerial" | "road">("aerial");
  const [flat, setFlat] = useState(false);
  const [showValues, setShowValues] = useState(true);
  const [orbiting, setOrbiting] = useState(false);
  const [panoOpen, setPanoOpen] = useState(false);
  // With a Google key the photoreal view is the default; without one, the aerial map.
  const [photoreal, setPhotoreal] = useState(google3dAvailable);
  const [google3dError, setGoogle3dError] = useState("");
  const [navigationRoute, setNavigationRoute] = useState<NavigationRoute | null>(null);
  const usePhoto = photoreal && google3dAvailable && !google3dError;

  const camera = (): Camera =>
    usePhoto
      ? {
          flyAround: () => photo.current?.flyAround(),
          stop: () => photo.current?.stop(),
          rotate: (deg) => photo.current?.rotate(deg),
          zoom: (factor) => photo.current?.zoom(factor),
          reset: () => photo.current?.reset(),
        }
      : {
          flyAround: () => map.current?.flyAround(),
          stop: () => map.current?.stopOrbit(),
          rotate: (deg) => map.current?.rotate(deg),
          zoom: (factor) => map.current?.zoom(factor),
          reset: () => map.current?.fitParcel(),
        };

  const flyAround = () => {
    setPanoOpen(false);
    camera().flyAround();
  };

  return (
    <div className="app">
      {usePhoto ? (
        <Google3D
          ref={photo}
          page={page}
          navigationRoute={navigationRoute}
          onOrbitChange={setOrbiting}
          onError={setGoogle3dError}
        />
      ) : (
        <MapScene
          ref={map}
          page={page}
          mode={mode}
          flat={flat}
          showValues={showValues}
          navigationRoute={navigationRoute}
          onOrbitChange={setOrbiting}
        />
      )}

      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          Snaphomz
        </div>
        <label className="search">
          <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
            <path d="M12 21s7-5.1 7-11a7 7 0 1 0-14 0c0 5.9 7 11 7 11z" fill="none" stroke="currentColor" strokeWidth="1.7" />
          </svg>
          <input value={fullAddress(page)} readOnly aria-label="Current address" />
          <button aria-label="Clear address" onClick={() => { window.location.href = window.location.pathname; }}>×</button>
        </label>
        <NavigationSearch
          origin={page.lonLat}
          onRouteChange={(route) => {
            setNavigationRoute(route);
            if (!route) return;
            camera().stop();
            setPanoOpen(false);
          }}
        />
        <div className="topbar-right">
          <button className="ghost">Chat</button>
          <button className="avatar" aria-label="Account">N</button>
        </div>
      </header>

      <div className="modes" role="group" aria-label="Map layers">
        <button
          className={mode === "road" && !usePhoto ? "is-on" : ""}
          onClick={() => {
            setPhotoreal(false);
            setMode(mode === "road" ? "aerial" : "road");
          }}
        >
          Road
        </button>
        <button className={flat ? "" : "is-on"} onClick={() => setFlat((value) => !value)}>
          3D
        </button>
        <button className={showValues ? "is-on" : ""} onClick={() => setShowValues((value) => !value)}>
          Values
        </button>
        {google3dAvailable && (
          <button className={photoreal ? "is-on" : ""} onClick={() => setPhotoreal((value) => !value)}>
            Photo 3D
          </button>
        )}
      </div>

      <div className="camera" role="group" aria-label="Camera controls">
        <button aria-label="Rotate left" title="Rotate left" onClick={() => camera().rotate(-30)}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        <button aria-label="Rotate right" title="Rotate right" onClick={() => camera().rotate(30)}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        <span className="camera-sep" />
        <button aria-label="Zoom in" title="Zoom in" onClick={() => camera().zoom(0.7)}>+</button>
        <button aria-label="Zoom out" title="Zoom out" onClick={() => camera().zoom(1.4)}>−</button>
        <span className="camera-sep" />
        <button aria-label="Reset view" title="Back to the block" onClick={() => camera().reset()}>
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.3-5.6M4 4v4h4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      </div>

      <ListingPanel
        page={page}
        orbiting={orbiting}
        onFlyAround={flyAround}
        onStopOrbit={() => camera().stop()}
        onStreetView={() => {
          camera().stop();
          setPanoOpen(true);
        }}
        onFlyTo={(lonLat) => {
          if (!usePhoto) map.current?.flyTo(lonLat);
        }}
      />

      {page.address.line && (
        <figure className="locate" aria-hidden="true">
          <span className="locate-dot" />
          {page.address.line.toUpperCase()}
        </figure>
      )}

      {panoOpen && page.lonLat && (
        <StreetView page={page} onClose={() => setPanoOpen(false)} />
      )}
    </div>
  );
}
