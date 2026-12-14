import { useState, type FormEvent } from "react";
import {
  computeDrivingRoute,
  searchNearbyPlaces,
  type NavigationPlace,
  type NavigationRoute,
} from "./service";

type Props = {
  origin: [number, number] | null;
  onRouteChange(route: NavigationRoute | null): void;
};

const quickSearches = ["Schools", "Shopping centers", "Grocery stores", "Parks"];

export function NavigationSearch({ origin, onRouteChange }: Props) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<NavigationPlace[]>([]);
  const [route, setRoute] = useState<NavigationRoute | null>(null);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [routingId, setRoutingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const search = async (value: string) => {
    const clean = value.trim();
    if (!clean || !origin) return;
    setQuery(clean);
    setOpen(true);
    setSearching(true);
    setError("");
    setRoute(null);
    onRouteChange(null);
    try {
      const found = await searchNearbyPlaces(clean, origin);
      setResults(found);
      if (!found.length) setError("No nearby places found. Try a broader search.");
    } catch (reason) {
      setResults([]);
      setError(reason instanceof Error ? reason.message : "Nearby search failed.");
    } finally {
      setSearching(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void search(query);
  };

  const choose = async (place: NavigationPlace) => {
    if (!origin) return;
    setRoutingId(place.id);
    setError("");
    try {
      const next = await computeDrivingRoute(origin, place);
      setRoute(next);
      onRouteChange(next);
      setOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Route calculation failed.");
    } finally {
      setRoutingId(null);
    }
  };

  const clear = () => {
    setQuery("");
    setResults([]);
    setRoute(null);
    setError("");
    setOpen(false);
    onRouteChange(null);
  };

  return (
    <div className={`nav-search${open ? " is-open" : ""}`}>
      <form className="nav-search-form" onSubmit={submit}>
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
          <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <path d="m16 16 4 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onFocus={() => setOpen(true)}
          placeholder="Find schools, shopping, parks…"
          aria-label="Find nearby places"
          disabled={!origin}
        />
        {query && <button type="button" className="nav-clear" onClick={clear} aria-label="Clear nearby search">×</button>}
        <button className="nav-go" type="submit" disabled={!origin || !query.trim() || searching}>
          {searching ? "…" : "Find"}
        </button>
      </form>

      {open && (
        <div className="nav-results">
          {!results.length && !searching && !error && (
            <>
              <strong className="nav-results-title">What’s nearby?</strong>
              <div className="nav-quick">
                {quickSearches.map((label) => (
                  <button key={label} onClick={() => void search(label)}>{label}</button>
                ))}
              </div>
            </>
          )}
          {searching && <p className="nav-state"><span className="spinner" /> Finding nearby places…</p>}
          {error && <p className="nav-error">{error}</p>}
          {route && (
            <div className="nav-route-summary">
              <span>Driving to</span>
              <strong>{route.destination.name}</strong>
              <div><b>{route.durationMinutes} min</b><span>{route.distanceMiles.toFixed(1)} mi</span></div>
            </div>
          )}
          {results.length > 0 && !searching && (
            <ul className="nav-place-list">
              {results.map((place) => (
                <li key={place.id}>
                  <button className={route?.destination.id === place.id ? "is-selected" : ""} onClick={() => void choose(place)} disabled={routingId !== null}>
                    <span className="nav-place-icon" aria-hidden="true">↗</span>
                    <span className="nav-place-copy">
                      <strong>{place.name}</strong>
                      <small>{place.kind} · {place.durationMinutes} min · {place.distanceMiles.toFixed(1)} mi drive{place.rating ? ` · ★ ${place.rating.toFixed(1)}` : ""}</small>
                      <em>{place.address}</em>
                    </span>
                    <span className="nav-place-action">{routingId === place.id ? "Routing…" : "Route"}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {route && !open && (
        <div className="nav-trip">
          <span className="nav-trip-mark" aria-hidden="true">↗</span>
          <div>
            <strong>{route.destination.name}</strong>
            <span>{route.durationMinutes} min · {route.distanceMiles.toFixed(1)} mi</span>
          </div>
          <button onClick={clear} aria-label="Close route">×</button>
        </div>
      )}
    </div>
  );
}
