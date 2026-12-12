import type { ReactNode } from "react";
import {
  askingVsAssessed,
  money,
  shortDate,
  type PropertyPage,
} from "../data/property";

type Props = {
  page: PropertyPage;
  orbiting: boolean;
  onFlyAround(): void;
  onStopOrbit(): void;
  onStreetView(): void;
  onFlyTo(lonLat: [number, number]): void;
};

const Section = ({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) => (
  <section className="sect">
    <div className="sect-head">
      <h2>{title}</h2>
      {aside}
    </div>
    {children}
  </section>
);

const Row = ({ label, value, note }: { label: string; value: ReactNode; note?: string }) => (
  <div className="row">
    <span className="row-label">
      {label}
      {note && <em>{note}</em>}
    </span>
    <span className="row-value">{value}</span>
  </div>
);

const feet = (value: number) => `${Math.round(value).toLocaleString()} ft`;

/**
 * The property page. Every value is read from the record the API returned; a section whose
 * data is missing is dropped, because a blank row is honest and a plausible one is not.
 */
export function ListingPanel({ page, orbiting, onFlyAround, onStopOrbit, onStreetView, onFlyTo }: Props) {
  const p = page;
  const a = p.assessor;
  const s = p.stats;
  const market = p.market;
  const askingVs = askingVsAssessed(p);
  const listed = shortDate(p.listingDate);
  const lastSale = shortDate(a?.lastSaleDate ?? null);

  const stats: Array<{ value: string | number; label: string; suffix?: string }> = [];
  if (s.beds !== null) stats.push({ value: s.beds, label: "Beds" });
  if (s.bathsFull !== null) {
    stats.push({
      value: s.bathsHalf ? `${s.bathsFull} full` : `${s.bathsFull}`,
      label: s.bathsHalf ? `Baths · ${s.bathsHalf} half` : "Baths",
    });
  } else if (s.baths !== null) {
    stats.push({ value: s.baths, label: "Baths" });
  }
  if (s.sqft !== null) stats.push({ value: s.sqft.toLocaleString(), label: "Living area", suffix: "ft²" });
  if (s.lotAcres !== null) stats.push({ value: s.lotAcres, label: "Lot size", suffix: "ac" });
  if (s.yearBuilt !== null) stats.push({ value: s.yearBuilt, label: "Year built" });
  if (s.stories !== null) stats.push({ value: s.stories, label: "Stories" });
  if (s.garage !== null) stats.push({ value: s.garage, label: "Parking" });

  const rows: ReactNode[] = [];
  if (p.askingPrice !== null) rows.push(<Row key="asking" label="Asking price" value={money(p.askingPrice)} />);
  if (p.pricePerSqFt !== null) rows.push(<Row key="ppsf" label="Price per ft²" value={`$${Math.round(p.pricePerSqFt)}`} />);
  if (a?.assessedValue !== null && a?.assessedValue !== undefined) {
    rows.push(<Row key="assessed" label="Assessed value" note="county roll" value={money(a.assessedValue)} />);
  }
  if (a?.assessedLand !== null && a?.assessedLand !== undefined) {
    rows.push(<Row key="land" label="Assessed land" value={money(a.assessedLand)} />);
  }
  if (a?.assessedImprovements !== null && a?.assessedImprovements !== undefined) {
    rows.push(<Row key="improvements" label="Assessed improvements" value={money(a.assessedImprovements)} />);
  }
  if (a?.estimatedValue !== null && a?.estimatedValue !== undefined && a.estimatedValue !== a.assessedValue) {
    rows.push(<Row key="estimate" label="County market estimate" value={money(a.estimatedValue)} />);
  }
  if (a?.lastSalePrice !== null && a?.lastSalePrice !== undefined) {
    rows.push(<Row key="lastSale" label="Last sale" note={lastSale ?? undefined} value={money(a.lastSalePrice)} />);
  }
  if (a?.taxAmount !== null && a?.taxAmount !== undefined) {
    rows.push(<Row key="tax" label="Property tax" note="listing sheet" value={money(a.taxAmount)} />);
  }
  if (a?.yearsOwned !== null && a?.yearsOwned !== undefined) {
    rows.push(<Row key="owned" label="Years owned" value={`${a.yearsOwned}`} />);
  }
  if (a?.floodZone !== null && a?.floodZone !== undefined) {
    rows.push(<Row key="flood" label="FEMA flood zone" value={a.floodZone} />);
  }
  if (s.hoaFee !== null && s.hoaFee > 0) {
    rows.push(<Row key="hoa" label="HOA fee" note="listing sheet" value={money(s.hoaFee)} />);
  }

  return (
    <aside className="panel">
      <div className="crumbs">
        <a href="#" onClick={(event) => event.preventDefault()}>Map</a>
        <span>›</span>
        <a href="#" onClick={(event) => event.preventDefault()}>{p.address.state ?? "—"}</a>
        <span>›</span>
        <a href="#" onClick={(event) => event.preventDefault()}>{p.address.zip ?? "—"}</a>
        <span>›</span>
        <strong>{(p.address.line ?? "LISTING").toUpperCase()}</strong>
        <div className="crumbs-tools">
          <button title="Save this home" aria-label="Save this home">
            <svg viewBox="0 0 24 24" width="15" height="15"><path d="M12 3.6l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8L3.5 9.8l5.9-.9z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
          </button>
          <button title="Share" aria-label="Share">
            <svg viewBox="0 0 24 24" width="15" height="15"><path d="M9 13.5l6-3M9 10.5l6 3M7 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0zm14-5.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0zm0 11a2 2 0 1 1-4 0 2 2 0 0 1 4 0z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
          </button>
        </div>
      </div>

      <div className="hero">
        <div className="hero-tags">
          {s.subtype && <span className="tag">{s.subtype}</span>}
          {p.status && <span className="tag tag--ghost">{p.status}</span>}
          {s.propertyType && s.propertyType !== s.subtype && <span className="tag tag--ghost">{s.propertyType}</span>}
        </div>
        <h1 className="price">
          {p.askingPrice === null ? "Price not stated" : money(p.askingPrice)}
          {p.pricePerSqFt !== null && <span className="price-unit">${Math.round(p.pricePerSqFt)} / ft²</span>}
        </h1>
        <p className="hero-meta">
          Asking price
          {p.daysOnMarket !== null && <> · {p.daysOnMarket} days on market</>}
          {listed && <> · listed {listed}</>}
          {p.mlsNumber && <> · MLS# {p.mlsNumber}</>}
        </p>
        {a?.lastSalePrice !== null && a?.lastSalePrice !== undefined ? (
          <p className="hero-sold">
            Last sold for <strong>{money(a.lastSalePrice)}</strong>
            {lastSale && <> on {lastSale}</>}
          </p>
        ) : lastSale ? (
          <p className="hero-sold">
            Ownership of record since <strong>{lastSale}</strong>
            {a?.yearsOwned ? <> · {a.yearsOwned} years</> : null}
          </p>
        ) : null}
        <div className="hero-address">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 21s7-5.1 7-11a7 7 0 1 0-14 0c0 5.9 7 11 7 11z" fill="none" stroke="currentColor" strokeWidth="1.7" /><circle cx="12" cy="10" r="2.6" fill="currentColor" /></svg>
          <div>
            <strong>{(p.address.line ?? "Address not stated").toUpperCase()}</strong>
            <span>
              {[p.address.city, [p.address.state, p.address.zip].filter(Boolean).join(" ")]
                .filter(Boolean)
                .join(", ")}
              {(p.address.subdivision ?? p.address.neighborhood)
                ? ` · ${p.address.subdivision ?? p.address.neighborhood}`
                : ""}
            </span>
          </div>
        </div>
      </div>

      <div className="acts">
        <button className="act" onClick={onStreetView} disabled={!p.lonLat}>
          <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><circle cx="12" cy="10" r="3.2" fill="none" stroke="currentColor" strokeWidth="1.7" /><path d="M2.8 19.5c2.2-2.3 5.4-3.6 9.2-3.6s7 1.3 9.2 3.6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>
          Street View
        </button>
        <button className={`act${orbiting ? " act--live" : ""}`} onClick={orbiting ? onStopOrbit : onFlyAround}>
          {orbiting ? (
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" /></svg>
          ) : (
            <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path d="M12 3.2c4.6 0 8.3 3.1 8.3 6.9S16.6 17 12 17c-1.6 0-3.1-.4-4.3-1L4 17.4l1.5-3.4A6.6 6.6 0 0 1 3.7 10c0-3.8 3.7-6.9 8.3-6.9z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /><circle cx="12" cy="10" r="1.6" fill="currentColor" /></svg>
          )}
          {orbiting ? "Stop" : "Fly around"}
        </button>
        {p.listingUrl && (
          <a className="act" href={p.listingUrl} target="_blank" rel="noreferrer">
            MLS listing
          </a>
        )}
      </div>

      {p.photos.length > 0 && (
        <div className="shots">
          {p.photos.map((src, index) => (
            <figure key={src}>
              <img src={src} alt={`${p.address.line ?? "Listing"} photo ${index + 1}`} loading="lazy" />
            </figure>
          ))}
          {p.photoCount > p.photos.length && (
            <span className="shots-note">
              {p.photoCount.toLocaleString()} photos on the listing · {p.photos.length} shown
            </span>
          )}
        </div>
      )}

      {stats.length > 0 && (
        <div className="stats">
          {stats.map((stat) => (
            <div className="stat" key={stat.label}>
              <strong>
                {stat.value}
                {stat.suffix && <em>{stat.suffix}</em>}
              </strong>
              <span>{stat.label}</span>
            </div>
          ))}
        </div>
      )}

      {rows.length > 0 && (
        <Section
          title="Price & assessment"
          aside={<span className="sect-aside">{p.address.county ? `${p.address.county} County` : "County records"}</span>}
        >
          <div className="rows">{rows}</div>
          {askingVs !== null && (
            <p className="note">
              Asking price is <strong>{Math.abs(askingVs * 100).toFixed(1)}%</strong>{" "}
              {askingVs >= 0 ? "above" : "below"} the county's assessed value. An assessment is
              a tax basis, not an appraisal.
            </p>
          )}
        </Section>
      )}

      {(p.remarks || p.features.length > 0) && (
        <Section title="Property facts">
          {p.remarks && <p className="remarks">{p.remarks}</p>}
          {p.features.length > 0 && (
            <div className="rows rows--two">
              {p.features.map((fact) => (
                <Row key={fact.label} label={fact.label} value={fact.value} />
              ))}
            </div>
          )}
        </Section>
      )}

      {p.schools.length > 0 && (
        <Section
          title="Assigned schools"
          aside={<span className="sect-aside">{p.schools[0]?.level ? "per the MLS" : ""}</span>}
        >
          <ul className="schools">
            {p.schools.map((school) => (
              <li key={school.name}>
                <span className={`school-kind school-kind--${school.kind.toLowerCase()}`}>{school.kind}</span>
                <div>
                  <strong>{school.name}</strong>
                  <span>{school.level}</span>
                </div>
              </li>
            ))}
          </ul>
          <p className="note">Ratings, distance and attendance boundaries are not in this dataset.</p>
        </Section>
      )}

      {market && (
        <Section
          title={`${p.address.city ?? "Local"} ${market.zip ?? ""} market`.trim()}
          aside={<span className="pill">{market.radiusMiles} mi sample</span>}
        >
          <div className="market-stats">
            <div>
              <strong>{market.counts.Active?.toLocaleString() ?? "—"}</strong>
              <span>Active in ZIP</span>
            </div>
            <div>
              <strong>{market.counts.Pending?.toLocaleString() ?? "—"}</strong>
              <span>Pending</span>
            </div>
            <div>
              <strong>{market.counts.Closed?.toLocaleString() ?? "—"}</strong>
              <span>Closed sales on record</span>
            </div>
          </div>
          <div className="rows">
            {market.medianAsking !== null && (
              <Row
                label="Median asking price"
                note={`${market.sampleSize} active listing${market.sampleSize === 1 ? "" : "s"} nearby`}
                value={money(market.medianAsking)}
              />
            )}
            {market.medianPerSqFt !== null && (
              <Row label="Median asking $/ft²" note="same sample" value={`$${market.medianPerSqFt}`} />
            )}
          </div>
          <p className="note">
            Counts and medians describe the {market.zip ?? "ZIP"} active market, sampled from{" "}
            {market.sampleSize} listing{market.sampleSize === 1 ? "" : "s"}. Closed sale prices are
            not part of this view.
          </p>
        </Section>
      )}

      {p.nearby.length > 0 && (
        <Section title="Other homes for sale nearby" aside={<span className="sect-aside">Click to fly there</span>}>
          <ul className="near">
            {p.nearby.map((home) => (
              <li key={home.listingId}>
                <button onClick={() => onFlyTo(home.lonLat)}>
                  <div>
                    <strong>{home.address}</strong>
                    <span>
                      {feet(home.distanceFt)} · {[home.beds && `${home.beds} bd`, home.baths && `${home.baths} ba`, home.sqft && `${home.sqft.toLocaleString()} ft²`]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </div>
                  <em>{money(home.listPrice, true)}</em>
                </button>
                {home.uiUrl && (
                  <a className="near-link" href={home.uiUrl}>
                    View
                  </a>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {p.agent && (p.agent.name || p.agent.office || p.agent.phone) && (
        <Section title="Listing agent" aside={<span className="sect-aside">from the MLS</span>}>
          <div className="rows">
            {p.agent.name && <Row label="Agent" value={p.agent.name} />}
            {p.agent.office && <Row label="Office" value={p.agent.office} />}
            {p.agent.phone && (
              <Row label="Phone" value={<a href={`tel:${p.agent.phone.replace(/[^\d+]/g, "")}`}>{p.agent.phone}</a>} />
            )}
          </div>
        </Section>
      )}

      <footer className="panel-foot">
        <p>
          Listing data from the MLS via RealEstateAPI · assessment from the {p.address.county ?? "county"} roll ·
          imagery from Esri, OpenStreetMap and Google. Asking prices and assessed values are different things.
        </p>
        <p className="demo-note">
          {p.listingId !== null ? `Listing ${p.listingId} · ` : ""}
          loaded {shortDate(p.generatedAt) ?? "just now"}
          {p.address.county ? ` · ${p.address.county} County` : ""}
        </p>
      </footer>
    </aside>
  );
}
