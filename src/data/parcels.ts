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

const PARCEL_SOURCES = [
  {
    url: "https://services5.arcgis.com/bVphnK8rPe5MHUSr/arcgis/rest/services/Hays_County_Parcels/FeatureServer/0/query",
    idField: "prop_id",
  },
  {
    url: "https://services1.arcgis.com/HGcSYZ5bvjRswoCb/ArcGIS/rest/services/TCAD_Parcels_Dec_2025/FeatureServer/0/query",
    idField: "PROP_ID",
  },
] as const;
const parcelRequests = new Map<string, Promise<Feature<Geometry, ParcelProps> | null>>();

function parcelAtPoint(
  lonLat: [number, number],
  address: string | null,
  acres = 0,
): Promise<Feature<Geometry, ParcelProps> | null> {
  const bundled = parcelForAddress(address);
  if (bundled) return Promise.resolve(bundled);

  const [lng, lat] = lonLat;
  const key = `${lng.toFixed(6)},${lat.toFixed(6)}`;
  const existing = parcelRequests.get(key);
  if (existing) return existing;

  const request = (async () => {
    for (const source of PARCEL_SOURCES) {
      const query = new URLSearchParams({
        geometry: `${lng},${lat}`,
        geometryType: "esriGeometryPoint",
        inSR: "4326",
        spatialRel: "esriSpatialRelIntersects",
        outFields: source.idField,
        returnGeometry: "true",
        outSR: "4326",
        f: "geojson",
      });
      try {
        const response = await fetch(`${source.url}?${query}`);
        if (!response.ok) continue;
        const collection = (await response.json()) as FeatureCollection<Geometry, Record<string, unknown>>;
        const feature = collection.features[0];
        if (!feature?.geometry) continue;
        return {
          type: "Feature",
          geometry: feature.geometry,
          properties: {
            propId: String(feature.properties?.[source.idField] ?? key),
            address: address ?? "Property",
            acres,
          },
        } satisfies Feature<Geometry, ParcelProps>;
      } catch {
        // Try the next county source; pins remain as a final visual fallback.
      }
    }
    return null;
  })();
  parcelRequests.set(key, request);
  return request;
}

/**
 * Resolve the selected lot from the bundled demo geometry first, then from Hays County's
 * public parcel layer. The coordinate query is important: listing street text varies, but
 * the point-in-polygon lookup still returns the exact lot the listing sits on.
 */
export function parcelForProperty(page: PropertyPage): Promise<Feature<Geometry, ParcelProps> | null> {
  if (!page.lonLat) return Promise.resolve(parcelForAddress(page.address.line));
  return parcelAtPoint(page.lonLat, page.address.line, page.stats.lotAcres ?? 0);
}

/** Resolve every nearby active listing to its lot polygon, de-duplicated by parcel id. */
export async function parcelsForNearbyProperties(
  page: PropertyPage,
): Promise<Array<Feature<Geometry, ParcelProps>>> {
  const resolved = await Promise.all(
    page.nearby.map((home) => parcelAtPoint(home.lonLat, home.address)),
  );
  const unique = new Map<string, Feature<Geometry, ParcelProps>>();
  for (const feature of resolved) {
    if (feature) unique.set(feature.properties.propId, feature);
  }
  return [...unique.values()];
}

export const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
