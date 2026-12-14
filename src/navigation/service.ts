import { loadMaps3d } from "../map/Google3D";

export type NavigationPlace = {
  id: string;
  name: string;
  address: string;
  kind: string;
  rating: number | null;
  lonLat: [number, number];
  distanceMiles: number;
  durationMinutes: number;
};

export type NavigationRoute = {
  destination: NavigationPlace;
  path: Array<[number, number]>;
  durationMinutes: number;
  distanceMiles: number;
};

type LatLngLike = {
  lat: number | (() => number);
  lng: number | (() => number);
};

const coordinate = (value: LatLngLike): [number, number] => {
  const lat = typeof value.lat === "function" ? value.lat() : value.lat;
  const lng = typeof value.lng === "function" ? value.lng() : value.lng;
  return [lng, lat];
};

async function importGoogleLibrary<T>(name: string): Promise<T> {
  await loadMaps3d();
  if (!window.google) throw new Error("Google Maps is not available.");
  return window.google.maps.importLibrary(name) as Promise<T>;
}

const categoryType = (query: string): string | null => {
  const value = query.toLowerCase();
  if (value.includes("school")) return "school";
  if (value.includes("shopping") || value.includes("mall")) return "shopping_mall";
  if (value.includes("grocery") || value.includes("supermarket")) return "grocery_store";
  if (value.includes("park")) return "park";
  return null;
};

async function addDrivingMetrics(
  origin: [number, number],
  places: Array<Omit<NavigationPlace, "distanceMiles" | "durationMinutes">>,
): Promise<NavigationPlace[]> {
  if (!places.length) return [];
  type MatrixItem = { distanceMeters?: number; durationMillis?: number; condition?: string };
  const { RouteMatrix } = await importGoogleLibrary<{
    RouteMatrix: {
      computeRouteMatrix(request: Record<string, unknown>): Promise<{
        matrix: { rows: Array<{ items: MatrixItem[] }> };
      }>;
    };
  }>("routes");
  const [originLng, originLat] = origin;
  const { matrix } = await RouteMatrix.computeRouteMatrix({
    origins: [{ lat: originLat, lng: originLng }],
    destinations: places.map(({ lonLat: [placeLng, placeLat] }) => ({ lat: placeLat, lng: placeLng })),
    travelMode: "DRIVING",
    routingPreference: "TRAFFIC_AWARE",
    fields: ["distanceMeters", "durationMillis", "condition"],
  });
  const items = matrix.rows[0]?.items ?? [];
  return places
    .flatMap((place, index) => {
      const item = items[index];
      if (!item || item.condition === "ROUTE_NOT_FOUND" || item.distanceMeters === undefined || item.durationMillis === undefined) return [];
      return [{
        ...place,
        distanceMiles: item.distanceMeters / 1609.344,
        durationMinutes: Math.max(1, Math.round(item.durationMillis / 60_000)),
      }];
    })
    .sort((a, b) => a.distanceMiles - b.distanceMiles || a.durationMinutes - b.durationMinutes)
    .slice(0, 10);
}

export async function searchNearbyPlaces(
  query: string,
  origin: [number, number],
): Promise<NavigationPlace[]> {
  const { Place } = await importGoogleLibrary<{
    Place: {
      searchByText(request: Record<string, unknown>): Promise<{ places: Array<Record<string, unknown>> }>;
      searchNearby(request: Record<string, unknown>): Promise<{ places: Array<Record<string, unknown>> }>;
    };
  }>("places");
  const [lng, lat] = origin;
  const fields = ["id", "displayName", "formattedAddress", "location", "primaryTypeDisplayName", "rating"];
  const type = categoryType(query);
  const { places } = type
    ? await Place.searchNearby({
        fields,
        includedTypes: [type],
        locationRestriction: { center: { lat, lng }, radius: 16_000 },
        rankPreference: "DISTANCE",
        language: "en-US",
        region: "us",
        // Pull a wider candidate set, then rank the best ten by actual driving
        // distance below. This avoids losing a close place behind a road barrier.
        maxResultCount: 20,
      })
    : await Place.searchByText({
        textQuery: query,
        fields,
        locationBias: { center: { lat, lng }, radius: 16_000 },
        rankPreference: "DISTANCE",
        language: "en-US",
        region: "us",
        maxResultCount: 20,
      });

  const candidates = places
    .flatMap((place) => {
      const location = place.location as LatLngLike | undefined;
      if (!location) return [];
      const lonLat = coordinate(location);
      return [{
        id: String(place.id ?? `${lonLat[0]},${lonLat[1]}`),
        name: String(place.displayName ?? "Unnamed place"),
        address: String(place.formattedAddress ?? "Address unavailable"),
        kind: String(place.primaryTypeDisplayName ?? "Place"),
        rating: typeof place.rating === "number" ? place.rating : null,
        lonLat,
      }];
    });
  return addDrivingMetrics(origin, candidates);
}

export async function computeDrivingRoute(
  origin: [number, number],
  destination: NavigationPlace,
): Promise<NavigationRoute> {
  type RouteResult = {
    path?: LatLngLike[];
  };
  const { Route } = await importGoogleLibrary<{
    Route: {
      computeRoutes(request: Record<string, unknown>): Promise<{ routes: RouteResult[] }>;
    };
  }>("routes");
  const [originLng, originLat] = origin;
  const [destinationLng, destinationLat] = destination.lonLat;
  const { routes } = await Route.computeRoutes({
    origin: { lat: originLat, lng: originLng },
    destination: { lat: destinationLat, lng: destinationLng },
    travelMode: "DRIVING",
    routingPreference: "TRAFFIC_AWARE",
    fields: ["path"],
  });
  const route = routes[0];
  if (!route?.path?.length) throw new Error("No driving route was found for this destination.");
  return {
    destination,
    path: route.path.map(coordinate),
    // Reuse the exact matrix values shown in the result list so selecting a
    // destination never makes its displayed time or distance jump.
    durationMinutes: destination.durationMinutes,
    distanceMiles: destination.distanceMiles,
  };
}
