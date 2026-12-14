import type { Feature, FeatureCollection, Geometry } from "geojson";
import parcelsJson from "./parcels.json";
import type { PropertyPage } from "./property";

/**
 * County parcel outlines shipped with the build. The file covers one block, so it is only
 * drawn when the property being shown is actually in it — an outline under the wrong house
 * would be worse than no outline.
 */
export type ParcelProps = { propId: string; address: string; acres: number };

export const parcels = parcelsJson as unknown as FeatureCollection<Geometry, ParcelProps>;

const normalize = (value: string): string =>
  value.toLowerCase().replace(/[.,]/g, "").replace(/\s+/g, " ").trim();

export function parcelForAddress(line: string | null): Feature<Geometry, ParcelProps> | null {
  if (!line) return null;
  const wanted = normalize(line);
  return parcels.features.find((f) => normalize(f.properties.address) === wanted) ?? null;
}

const HAYS_PARCELS =
  "https://services5.arcgis.com/bVphnK8rPe5MHUSr/arcgis/rest/services/Hays_County_Parcels/FeatureServer/0/query";
const parcelRequests = new Map<string, Promise<Feature<Geometry, ParcelProps> | null>>();

/**
 * Resolve the selected lot from the bundled demo geometry first, then from Hays County's
 * public parcel layer. The coordinate query is important: listing street text varies, but
 * the point-in-polygon lookup still returns the exact lot the listing sits on.
 */
export function parcelForProperty(page: PropertyPage): Promise<Feature<Geometry, ParcelProps> | null> {
  const bundled = parcelForAddress(page.address.line);
  if (bundled) return Promise.resolve(bundled);
  if (!page.lonLat || !page.address.county?.toLowerCase().includes("hays")) return Promise.resolve(null);

  const [lng, lat] = page.lonLat;
  const key = `${lng.toFixed(6)},${lat.toFixed(6)}`;
  const existing = parcelRequests.get(key);
  if (existing) return existing;

  const request = (async () => {
    const query = new URLSearchParams({
      geometry: `${lng},${lat}`,
      geometryType: "esriGeometryPoint",
      inSR: "4326",
      spatialRel: "esriSpatialRelIntersects",
      outFields: "prop_id,situs_num,situs_street,situs_city",
      returnGeometry: "true",
      outSR: "4326",
      f: "geojson",
    });
    try {
      const response = await fetch(`${HAYS_PARCELS}?${query}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const collection = (await response.json()) as FeatureCollection<Geometry, Record<string, unknown>>;
      const feature = collection.features[0];
      if (!feature?.geometry) return null;
      return {
        type: "Feature",
        geometry: feature.geometry,
        properties: {
          propId: String(feature.properties?.prop_id ?? key),
          address: page.address.line ?? "Selected property",
          acres: page.stats.lotAcres ?? 0,
        },
      } satisfies Feature<Geometry, ParcelProps>;
    } catch (error) {
      console.warn("[Parcels] county boundary lookup failed:", error);
      return null;
    }
  })();
  parcelRequests.set(key, request);
  return request;
}

export const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
