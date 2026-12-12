import { useEffect, useRef, useState } from "react";
import { fullAddress, type PropertyPage } from "../data/property";
import { loadMaps3d as loadGoogleLib } from "../map/Google3D";

/**
 * Street View through the Maps JavaScript API (the key already works for Fly around), so it does not
 * depend on the Maps Embed API being enabled. Without a key, the keyless embed is used.
 */
const KEY = (import.meta.env.VITE_GOOGLE_MAPS_KEY as string | undefined) ?? "";
/** Only used if the record has no coordinates; Street View still opens somewhere real. */
const FALLBACK_CENTER: [number, number] = [-97.89, 30.18];

type PanoLib = {
  StreetViewPanorama: new (el: HTMLElement, options: Record<string, unknown>) => {
    setPov(pov: { heading: number; pitch: number }): void;
    setPosition(pos: { lat: number; lng: number }): void;
  };
  StreetViewPanorama_: unknown;
};

const keylessUrl = (lonLat: [number, number], heading: number): string => {
  const [lng, lat] = lonLat;
  return `https://www.google.com/maps/embed?origin=mfe&pb=!6m7!1m6!2m2!1d${lat}!2d${lng}!3f${heading}!4f-0!5f1`;
};

const openInMaps = (lonLat: [number, number], heading: number): string => {
  const [lng, lat] = lonLat;
  return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lng}&heading=${heading}&pitch=0`;
};

type Props = {
  page: PropertyPage;
  onClose(): void;
};

export function StreetView({ page, onClose }: Props) {
  const lonLat = page.lonLat ?? FALLBACK_CENTER;
  const address = fullAddress(page);
  const [heading, setHeading] = useState(0);
  const host = useRef<HTMLDivElement>(null);
  const pano = useRef<{ setPov(pov: { heading: number; pitch: number }): void } | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [error, setError] = useState("");

  // Build the panorama once per opening.
  useEffect(() => {
    if (!KEY) return;
    let alive = true;
    const [lng, lat] = lonLat;
    loadGoogleLib()
      .then(() => {
        if (!alive || !host.current) return;
        const maps = window.google!.maps as unknown as PanoLib;
        const instance = new maps.StreetViewPanorama(host.current, {
          position: { lat, lng },
          pov: { heading, pitch: 0 },
          zoom: 1,
          addressControl: false,
          fullscreenControl: false,
          motionTracking: false,
          linksControl: true,
          panControl: true,
          zoomControl: true,
          enableCloseButton: false,
        });
        pano.current = instance;
        setStatus("ready");
      })
      .catch((reason: unknown) => {
        if (!alive) return;
        setError(reason instanceof Error ? reason.message : String(reason));
        setStatus("failed");
      });
    return () => {
      alive = false;
    };
    // The panorama is created once; heading changes are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    pano.current?.setPov({ heading, pitch: 0 });
  }, [heading]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    document.body.classList.add("is-locked");
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.classList.remove("is-locked");
    };
  }, [onClose]);

  return (
    <div className="sv" role="dialog" aria-modal="true" aria-label={`Street View of ${address}`}>
      <div className="sv-frame">
        <header className="sv-bar">
          <div className="sv-title">
            <span className="sv-kicker">Street View</span>
            <strong>{address.toUpperCase()}</strong>
          </div>
          <div className="sv-actions">
            <a className="sv-link" href={openInMaps(lonLat, heading)} target="_blank" rel="noreferrer">
              Open in Maps
            </a>
            <button className="sv-close" onClick={onClose} aria-label="Close Street View">
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none" />
              </svg>
            </button>
          </div>
        </header>

        <div className="sv-stage">
          {KEY ? (
            <div className="sv-embed" ref={host} />
          ) : (
            <iframe
              key={heading}
              className="sv-embed"
              title={`Street View — ${address}`}
              src={keylessUrl(lonLat, heading)}
              allow="fullscreen"
              referrerPolicy="no-referrer-when-downgrade"
            />
          )}
          {status === "loading" && KEY && (
            <div className="sv-loading">
              <span className="spinner" />
              <p>Standing in front of the house…</p>
            </div>
          )}
          {status === "failed" && (
            <div className="sv-loading">
              <p>Street View could not load: {error}</p>
            </div>
          )}
          <div className="sv-hint">Drag to look around · arrows to walk down the street</div>
        </div>

        <footer className="sv-foot">
          <span className="sv-credit">Imagery © Google · photos may not show the current state of the home</span>
          <div className="sv-headings" role="group" aria-label="Camera heading">
            {[0, 90, 180, 270].map((angle) => (
              <button
                key={angle}
                className={`sv-pill${heading === angle ? " is-on" : ""}`}
                onClick={() => setHeading(angle)}
              >
                {angle === 0 ? "North" : angle === 90 ? "East" : angle === 180 ? "South" : "West"}
              </button>
            ))}
          </div>
        </footer>
      </div>
    </div>
  );
}
