import type { StyleSpecification } from "maplibre-gl";

/**
 * Keyless base map for the property view. Esri World Imagery draped on AWS terrain tiles with
 * OpenFreeMap building footprints extruded on top, so a tilted camera reads as a neighbourhood
 * rather than a flat photo. The road mode is OpenFreeMap's own Liberty style — also keyless.
 *
 * Swapping in licensed imagery (or Google photorealistic tiles) is a change to this file only.
 */
export const SATELLITE_URL =
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
export const TERRAIN_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
export const VECTOR_URL = "https://tiles.openfreemap.org/planet";
export const GLYPHS_URL = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";
export const ROAD_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
export const ESRI_EXPORT = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export";

export function aerialStyle(): StyleSpecification {
  return {
    version: 8,
    glyphs: GLYPHS_URL,
    sources: {
      satellite: {
        type: "raster",
        tiles: [SATELLITE_URL],
        tileSize: 256,
        maxzoom: 19,
        attribution: "Imagery © Esri, Maxar, Earthstar Geographics",
      },
      terrain: {
        type: "raster-dem",
        tiles: [TERRAIN_URL],
        tileSize: 256,
        encoding: "terrarium",
        maxzoom: 15,
        attribution: "Terrain: Mapzen, USGS, AWS",
      },
      openmaptiles: {
        type: "vector",
        url: VECTOR_URL,
        attribution: "© OpenFreeMap © OpenMapTiles © OpenStreetMap contributors",
      },
    },
    layers: [
      { id: "background", type: "background", paint: { "background-color": "#0b1220" } },
      {
        id: "satellite",
        type: "raster",
        source: "satellite",
        paint: {
          "raster-saturation": -0.1,
          "raster-contrast": 0.08,
          "raster-brightness-max": 0.95,
        },
      },
      {
        id: "buildings",
        type: "fill-extrusion",
        source: "openmaptiles",
        "source-layer": "building",
        minzoom: 13.5,
        paint: {
          "fill-extrusion-color": "#e7e2d6",
          "fill-extrusion-height": ["coalesce", ["get", "render_height"], 7],
          "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
          "fill-extrusion-opacity": ["interpolate", ["linear"], ["zoom"], 13.5, 0, 14.2, 0.55],
          "fill-extrusion-vertical-gradient": true,
        },
      },
    ],
    terrain: { source: "terrain", exaggeration: 1.1 },
    sky: {
      "sky-color": "#7fb0e4",
      "horizon-color": "#dfe9f3",
      "fog-color": "#f1f5f9",
      "sky-horizon-blend": 0.6,
      "horizon-fog-blend": 0.72,
      "fog-ground-blend": 0.5,
      "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 12, 0.4, 16, 0],
    },
  };
}

/** Keyless aerial still of a lon/lat box, for the panel's view thumbnails. */
export function stillUrl(bounds: [number, number, number, number], size = [440, 300]): string {
  const [west, south, east, north] = bounds;
  const params = new URLSearchParams({
    bbox: `${west},${south},${east},${north}`,
    bboxSR: "4326",
    imageSR: "3857",
    size: `${size[0]},${size[1]}`,
    format: "jpg",
    f: "image",
  });
  return `${ESRI_EXPORT}?${params.toString()}`;
}
