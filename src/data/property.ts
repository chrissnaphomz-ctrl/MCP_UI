/**
 * The page the API hands us.
 *
 * Every figure here comes from the integration server (`/api/property`), which builds it
 * from the live MLS listing and county assessment. This file holds no sample values: a
 * field the API could not fill is null, and the panel leaves that section out rather than
 * showing a placeholder.
 */

export interface PageAddress {
  line: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  county: string | null;
  neighborhood: string | null;
  subdivision: string | null;
}

export interface PageStats {
  beds: number | null;
  baths: number | null;
  bathsFull: number | null;
  bathsHalf: number | null;
  bathsText: string | null;
  sqft: number | null;
  lotAcres: number | null;
  lotSqft: number | null;
  yearBuilt: number | null;
  stories: number | null;
  garage: number | null;
  propertyType: string | null;
  subtype: string | null;
  hoaFee: number | null;
}

export interface PageAssessor {
  assessedValue: number | null;
  assessedLand: number | null;
  assessedImprovements: number | null;
  estimatedValue: number | null;
  lastSalePrice: number | null;
  lastSaleDate: string | null;
  yearsOwned: number | null;
  propertyUse: string | null;
  floodZone: string | null;
  taxAmount: number | null;
}

export interface PageMarket {
  zip: string | null;
  radiusMiles: number;
  sampleSize: number;
  medianAsking: number | null;
  medianPerSqFt: number | null;
  counts: Record<string, number>;
}

export interface PageNearbyHome {
  listingId: number;
  address: string;
  listPrice: number | null;
  beds: number | null;
  baths: number | null;
  sqft: number | null;
  distanceFt: number;
  lonLat: [number, number];
  uiUrl: string;
}

export interface PageSchool {
  kind: "E" | "M" | "H";
  name: string;
  level: string;
}

export interface PageFeature {
  label: string;
  value: string;
}

export interface PropertyPage {
  listingId: number | null;
  mlsNumber: string | null;
  status: string | null;
  generatedAt: string;
  uiUrl: string;
  address: PageAddress;
  lonLat: [number, number] | null;
  askingPrice: number | null;
  pricePerSqFt: number | null;
  daysOnMarket: number | null;
  listingDate: string | null;
  listingUrl: string | null;
  remarks: string | null;
  stats: PageStats;
  features: PageFeature[];
  photos: string[];
  photoCount: number;
  assessor: PageAssessor | null;
  schools: PageSchool[];
  agent: { name: string | null; phone: string | null; office: string | null } | null;
  market: PageMarket | null;
  nearby: PageNearbyHome[];
}

/**
 * Where the integration server lives. Empty in development (the Vite proxy forwards /api);
 * in production set VITE_PROPERTY_API to the API's public origin, e.g. https://api.snaphomz.com.
 */
const API_ORIGIN = ((import.meta.env.VITE_PROPERTY_API as string | undefined) ?? "").replace(/\/+$/, "");
const API = `${API_ORIGIN}/api`;

export class PageError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/**
 * Ask the integration server for one property page.
 *
 * The query string is passed through untouched: a `?listing=` link from a tool result
 * addresses the same record it names, `?address=` resolves an address, and no parameter
 * at all shows the first active listing in the demo ZIP.
 */
export async function loadPropertyPage(search: string, signal?: AbortSignal): Promise<PropertyPage> {
  const params = new URLSearchParams(search);
  const query = new URLSearchParams();
  for (const key of ["listing", "address", "zip"]) {
    const value = params.get(key);
    if (value) query.set(key, value);
  }
  const endpoint = `${API}/property${query.size ? `?${query}` : ""}`;

  let response: Response;
  try {
    response = await fetch(endpoint, { signal, headers: { accept: "application/json" } });
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw new PageError(
      `The property API did not answer at ${API || "/api"}. In development start it with "npm run demo" in mcp_integration (port 8788).`,
      0,
    );
  }

  const body = (await response.json().catch(() => null)) as
    | { ok?: boolean; page?: PropertyPage; error?: string }
    | null;

  if (!response.ok || !body?.page) {
    throw new PageError(body?.error ?? `The property API returned HTTP ${response.status}.`, response.status);
  }
  return body.page;
}

export const money = (value: number | null | undefined, compact = false): string => {
  if (value === null || value === undefined) return "—";
  if (compact) {
    if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(value % 1_000_000 === 0 ? 0 : 1)}M`;
    return `$${Math.round(value / 1000)}K`;
  }
  return `$${Math.round(value).toLocaleString("en-US")}`;
};

export const fullAddress = (page: PropertyPage): string => {
  const stateZip = [page.address.state, page.address.zip].filter(Boolean).join(" ");
  return [page.address.line, page.address.city, stateZip].filter(Boolean).join(", ");
};

/** "Nov 26, 2026" — the API sends ISO dates; a page should not show a machine format. */
export const shortDate = (iso: string | null): string | null => {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};

/** Asking price against the county's assessed value, when both exist. */
export const askingVsAssessed = (page: PropertyPage): number | null => {
  const asking = page.askingPrice;
  const assessed = page.assessor?.assessedValue ?? null;
  if (asking === null || assessed === null || assessed === 0) return null;
  return asking / assessed - 1;
};
