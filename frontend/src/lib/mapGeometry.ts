import type { LngLatBoundsLike } from "maplibre-gl";
import type { Coordinates } from "./geo";
import type { MapRegion } from "./mapPoints";

/**
 * Géométrie partagée par les cartes MapLibre (activités, parcours) : cadrages
 * et cercle du rayon de recherche.
 */

export function regionBounds(region: MapRegion): LngLatBoundsLike {
  return [
    [region.longitude - region.longitudeDelta / 2, region.latitude - region.latitudeDelta / 2],
    [region.longitude + region.longitudeDelta / 2, region.latitude + region.latitudeDelta / 2],
  ];
}

/** Carré englobant un cercle de `radiusKm` autour d'un point. */
export function radiusBounds(center: Coordinates, radiusKm: number): LngLatBoundsLike {
  const dLat = radiusKm / 111;
  const dLng = radiusKm / (111 * Math.cos((center.latitude * Math.PI) / 180));
  return [
    [center.longitude - dLng, center.latitude - dLat],
    [center.longitude + dLng, center.latitude + dLat],
  ];
}

/** Cercle (polygone GeoJSON) du rayon de recherche. */
export function radiusPolygon(center: Coordinates, radiusKm: number): GeoJSON.Feature<GeoJSON.Polygon> {
  const steps = 64;
  const coordinates: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const angle = (2 * Math.PI * i) / steps;
    const dLat = (radiusKm / 111) * Math.sin(angle);
    const dLng = (radiusKm / (111 * Math.cos((center.latitude * Math.PI) / 180))) * Math.cos(angle);
    coordinates.push([center.longitude + dLng, center.latitude + dLat]);
  }
  return { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [coordinates] } };
}

/** Rectangle englobant une liste de points [longitude, latitude]. */
export function coordinatesBounds(coordinates: [number, number][]): LngLatBoundsLike {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of coordinates) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  return [[minX, minY], [maxX, maxY]];
}

/** Couleur de marque du territoire actif (variable CSS posée par TerritoryContext). */
export function brandColor(): string {
  return getComputedStyle(document.documentElement).getPropertyValue("--brand-primary").trim() || "#C4121A";
}
