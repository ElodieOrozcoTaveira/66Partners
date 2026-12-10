import type { LngLat } from "../db/schema.js";

/**
 * Commune d'un point GPS, via l'API Découpage administratif (geo.api.gouv.fr,
 * sans clé, 50 requêtes/s par IP) — la même source que la recherche de ville
 * du site (frontend/src/lib/villesInsee.ts).
 * Doc : https://geo.api.gouv.fr/decoupage-administratif/communes
 *
 * Deux usages :
 * - `atPoint` : un point isolé (un appel) ;
 * - `loadIndex` : beaucoup de points (import) — les contours des communes des
 *   départements voulus sont téléchargés une fois (un appel par département,
 *   ~2 Mo), puis chaque point est situé localement. Le service a des pics de
 *   latence de plusieurs secondes : un appel par point serait trop lent.
 */

const GEO_API_URL = process.env.GEO_API_URL ?? "https://geo.api.gouv.fr";
const TIMEOUT_MS = 30_000;
const MAX_ATTEMPTS = 3;

export interface CommuneWithCentre {
  name: string;
  inseeCode: string;
  departmentCode: string;
  population: number;
  /** [longitude, latitude] */
  centre: [number, number];
}

export interface CommuneAtPoint {
  name: string;
  inseeCode: string;
  departmentCode: string;
}

interface GeoApiCommune {
  nom: string;
  code: string;
  codeDepartement: string;
}

type Ring = LngLat[];
type Polygon = Ring[];

interface GeoJsonCommunes {
  features: {
    properties: GeoApiCommune;
    geometry: { type: "Polygon"; coordinates: Polygon } | { type: "MultiPolygon"; coordinates: Polygon[] } | null;
  }[];
}

/** GET JSON avec jusqu'à 3 essais espacés (erreur réseau, délai, 5xx). */
async function getJson<T>(url: URL): Promise<T> {
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (response.ok) return (await response.json()) as T;
      lastError = new Error(`geo.api.gouv.fr : HTTP ${response.status}`);
      if (response.status < 500) break;
    } catch (error) {
      lastError = error;
    }
    if (attempt < MAX_ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
  }
  throw lastError;
}

/** Point dans un anneau (lancer de rayon). */
function inRing([x, y]: LngLat, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Dans le contour extérieur et hors des trous. */
function inPolygon(point: LngLat, [outer, ...holes]: Polygon): boolean {
  return !!outer && inRing(point, outer) && !holes.some((hole) => inRing(point, hole));
}

interface IndexedCommune extends CommuneAtPoint {
  polygons: Polygon[];
  bbox: [number, number, number, number];
}

export class CommuneIndex {
  constructor(private readonly communes: IndexedCommune[]) {}

  get size(): number {
    return this.communes.length;
  }

  /** Commune contenant le point, ou null (hors des départements chargés). */
  locate(longitude: number, latitude: number): CommuneAtPoint | null {
    const point: LngLat = [longitude, latitude];
    for (const commune of this.communes) {
      const [minX, minY, maxX, maxY] = commune.bbox;
      if (longitude < minX || longitude > maxX || latitude < minY || latitude > maxY) continue;
      if (commune.polygons.some((polygon) => inPolygon(point, polygon))) {
        return { name: commune.name, inseeCode: commune.inseeCode, departmentCode: commune.departmentCode };
      }
    }
    return null;
  }
}

export const CommuneService = {
  /** Null si le point n'est dans aucune commune française (mer, étranger). */
  async atPoint(longitude: number, latitude: number): Promise<CommuneAtPoint | null> {
    const url = new URL("/communes", GEO_API_URL);
    url.searchParams.set("lat", latitude.toFixed(6));
    url.searchParams.set("lon", longitude.toFixed(6));
    url.searchParams.set("fields", "nom,code,codeDepartement");
    url.searchParams.set("format", "json");
    const [commune] = await getJson<GeoApiCommune[]>(url);
    if (!commune) return null;
    return { name: commune.nom, inseeCode: commune.code, departmentCode: commune.codeDepartement };
  },

  /** Communes d'un département avec population et centre (boucles pré-générées). */
  async listWithCentre(departmentCode: string): Promise<CommuneWithCentre[]> {
    const url = new URL(`/departements/${encodeURIComponent(departmentCode)}/communes`, GEO_API_URL);
    url.searchParams.set("fields", "nom,code,codeDepartement,population,centre");
    url.searchParams.set("format", "json");
    const data = await getJson<
      { nom: string; code: string; codeDepartement: string; population?: number; centre?: { coordinates: [number, number] } }[]
    >(url);
    return data
      .filter((commune) => commune.centre)
      .map((commune) => ({
        name: commune.nom,
        inseeCode: commune.code,
        departmentCode: commune.codeDepartement,
        population: commune.population ?? 0,
        centre: commune.centre!.coordinates,
      }));
  },

  /** Contours des communes des départements donnés (un appel par département). */
  async loadIndex(departmentCodes: string[]): Promise<CommuneIndex> {
    const communes: IndexedCommune[] = [];
    for (const code of departmentCodes) {
      const url = new URL(`/departements/${encodeURIComponent(code)}/communes`, GEO_API_URL);
      url.searchParams.set("fields", "nom,code,codeDepartement,contour");
      url.searchParams.set("format", "geojson");
      url.searchParams.set("geometry", "contour");
      const data = await getJson<GeoJsonCommunes>(url);
      for (const feature of data.features) {
        if (!feature.geometry) continue;
        const polygons =
          feature.geometry.type === "Polygon" ? [feature.geometry.coordinates] : feature.geometry.coordinates;
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const polygon of polygons) {
          for (const [x, y] of polygon[0] ?? []) {
            minX = Math.min(minX, x); maxX = Math.max(maxX, x);
            minY = Math.min(minY, y); maxY = Math.max(maxY, y);
          }
        }
        communes.push({
          name: feature.properties.nom,
          inseeCode: feature.properties.code,
          departmentCode: feature.properties.codeDepartement,
          polygons,
          bbox: [minX, minY, maxX, maxY],
        });
      }
    }
    return new CommuneIndex(communes);
  },
};
