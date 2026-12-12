import type { Feature, FeatureCollection, Geometry } from "geojson";
import parcelsJson from "./parcels.json";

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

export const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
