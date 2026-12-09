import i18n, { currentLocale } from "../i18n";
import api from "./axios";

/** Parcours (cf. backend/src/services/route.services.ts). */

export type LngLat = [number, number];
export type RouteDifficulty = "EASY" | "MODERATE" | "HARD" | "VERY_HARD";
export type RouteSource = "OSM" | "GENERATED" | "COMMUNITY";
export type TerrainKey = "paved" | "unpaved" | "path";
export type RouteVisibility = "PRIVATE" | "PENDING" | "PUBLIC";
export type SportLevel = "BEGINNER" | "INTERMEDIATE" | "ADVANCED" | "EXPERT";

/** Instruction de guidage sans texte (code openrouteservice), cf. instructionText. */
export interface RouteInstruction {
  type: number;
  name: string | null;
  distanceM: number;
  /** Indice du point du tracé où elle s'applique. */
  at: number;
  exit?: number;
}

export interface RouteTerrain {
  paved: number;
  unpaved: number;
  path: number;
  unknown: number;
}

export interface RouteSport {
  id: string;
  name: string;
  /** Déduit par nos règles (« convient aussi à… »), pas indiqué par la source. */
  derived?: boolean;
}

export interface RouteSummary {
  id: string;
  name: string;
  sports: RouteSport[];
  startCity: string | null;
  start: LngLat;
  distanceM: number;
  ascentM: number | null;
  descentM: number | null;
  isLoop: boolean;
  difficulty: RouteDifficulty | null;
  terrain: RouteTerrain | null;
  source: RouteSource;
  visibility: RouteVisibility;
  /** Null dans « Mes parcours » (pas de point de recherche). */
  distanceFromSearchM: number | null;
  estimatedDurationMin: number | null;
  preview: LngLat[];
}

export interface RouteDetail extends Omit<RouteSummary, "distanceFromSearchM" | "preview"> {
  description: string | null;
  end: LngLat;
  coordinates: LngLat[];
  minAltitudeM: number | null;
  maxAltitudeM: number | null;
  elevationProfile: [number, number][] | null;
  elevationSource: string | null;
  departmentCode: string | null;
  sourceLicense: string | null;
  sourceAttribution: string | null;
  sourceUrl: string | null;
  sourceUpdatedAt: string | null;
  verifiedAt: string | null;
  instructions: RouteInstruction[] | null;
  createdAt: string;
  isOwner: boolean;
  isFavorite: boolean;
  durationLevel: SportLevel;
}

export interface GenerationQuota {
  used: number;
  limit: number;
  available: boolean;
}

/** Parcours calculé par le générateur, pas encore enregistré. */
export interface GeneratedRoute {
  id: string;
  sport: RouteSport;
  type: "LOOP" | "ONE_WAY";
  requestedDistanceM: number | null;
  variant: number;
  coordinates: LngLat[];
  distanceM: number;
  ascentM: number | null;
  descentM: number | null;
  minAltitudeM: number | null;
  maxAltitudeM: number | null;
  elevationProfile: [number, number][] | null;
  elevationSource: string | null;
  terrain: RouteTerrain;
  instructions: RouteInstruction[];
  isLoop: boolean;
  startCity: string | null;
  difficulty: RouteDifficulty | null;
  estimatedDurationMin: number;
  durationLevel: SportLevel;
  sourceAttribution: string;
  savedRouteId: string | null;
  quota: GenerationQuota;
}

export interface GenerateRouteRequest {
  sportId: string;
  type: "LOOP" | "ONE_WAY";
  start: { lat: number; lng: number };
  end?: { lat: number; lng: number };
  distanceKm?: number;
  level?: SportLevel;
  variant: number;
}

export interface RouteFilters {
  sportId?: string;
  minKm?: number;
  maxKm?: number;
  maxAscent?: number;
  difficulty?: RouteDifficulty;
  loop?: boolean;
  terrain?: TerrainKey;
}

/** Rayons proposés (km) ; le serveur accepte 5 à 100. */
export const ROUTE_RADIUS_OPTIONS = [10, 25, 50, 100] as const;
export const DEFAULT_ROUTE_RADIUS_KM = 50;

/** Sports couverts par les parcours (noms en base). */
export const ROUTE_SPORT_NAMES = ["Running", "Trail", "Randonnée", "Cyclisme", "VTT"];

export async function fetchRoutes(params: {
  latitude: number;
  longitude: number;
  radiusKm: number;
  filters: RouteFilters;
  limit?: number;
}): Promise<RouteSummary[]> {
  const { filters } = params;
  const res = await api.get<{ routes: RouteSummary[] }>("/api/routes", {
    params: {
      lat: params.latitude.toFixed(5),
      lng: params.longitude.toFixed(5),
      radiusKm: params.radiusKm,
      limit: params.limit,
      ...filters,
      loop: filters.loop === undefined ? undefined : String(filters.loop),
    },
  });
  return res.data.routes;
}

export async function fetchRoute(id: string): Promise<RouteDetail> {
  const res = await api.get<{ route: RouteDetail }>(`/api/routes/${id}`);
  return res.data.route;
}

/**
 * Télécharge un GPX (la requête doit porter le jeton : pas de simple lien).
 * `path` : /api/routes/:id/gpx ou /api/routes/generations/:id/gpx.
 */
export async function downloadGpx(path: string, params?: Record<string, string>): Promise<void> {
  const res = await api.get<Blob>(path, { responseType: "blob", params });
  const disposition = String(res.headers["content-disposition"] ?? "");
  const fileName = /filename="([^"]+)"/.exec(disposition)?.[1] ?? "parcours.gpx";
  const url = URL.createObjectURL(res.data);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Fiche → résumé (carte de parcours), le tracé complet servant d'aperçu. */
export function toRouteSummary(detail: RouteDetail): RouteSummary {
  return { ...detail, preview: detail.coordinates, distanceFromSearchM: null };
}

export async function fetchFavoriteRoutes(): Promise<RouteSummary[]> {
  const res = await api.get<{ routes: RouteSummary[] }>("/api/routes/favorites");
  return res.data.routes;
}

export async function setRouteFavorite(id: string, favorite: boolean): Promise<void> {
  if (favorite) await api.put(`/api/routes/${id}/favorite`);
  else await api.delete(`/api/routes/${id}/favorite`);
}

/** Proposer un parcours généré aux autres membres, ou retirer la proposition. */
export async function proposeRoute(id: string, propose: boolean): Promise<RouteVisibility> {
  const res = await api.post<{ visibility: RouteVisibility }>(`/api/routes/${id}/${propose ? "propose" : "withdraw"}`);
  return res.data.visibility;
}

export async function fetchMyRoutes(): Promise<RouteSummary[]> {
  const res = await api.get<{ routes: RouteSummary[] }>("/api/routes/mine");
  return res.data.routes;
}

export async function deleteRoute(id: string): Promise<void> {
  await api.delete(`/api/routes/${id}`);
}

export async function fetchGenerationQuota(): Promise<GenerationQuota> {
  const res = await api.get<{ quota: GenerationQuota }>("/api/routes/generations/quota");
  return res.data.quota;
}

export async function generateRoute(request: GenerateRouteRequest): Promise<GeneratedRoute> {
  const res = await api.post<{ generation: GeneratedRoute }>("/api/routes/generate", request);
  return res.data.generation;
}

export async function saveGeneratedRoute(
  generationId: string,
  body: { name: string; description?: string },
): Promise<{ id: string }> {
  const res = await api.post<{ route: { id: string } }>(`/api/routes/generations/${generationId}/save`, body);
  return res.data.route;
}

/**
 * Sports du générateur (noms en base) : bornes et distance proposée (km).
 * Bornes identiques à celles du serveur (GENERATION_DISTANCE_KM).
 */
export const GENERATOR_SPORTS: Record<string, { min: number; max: number; default: number; step: number }> = {
  Running: { min: 1, max: 50, default: 8, step: 0.5 },
  Trail: { min: 1, max: 50, default: 15, step: 1 },
  Randonnée: { min: 1, max: 40, default: 10, step: 1 },
  Marche: { min: 1, max: 40, default: 5, step: 0.5 },
  Cyclisme: { min: 5, max: 100, default: 40, step: 5 },
  Gravel: { min: 5, max: 100, default: 30, step: 5 },
  VTT: { min: 3, max: 80, default: 25, step: 1 },
};

const t = (key: string, options?: Record<string, unknown>) => i18n.t(key, options) as string;

/** « 7,4 km » sous 10 km, « 23 km » au-delà. */
export function formatKm(meters: number): string {
  const km = meters / 1000;
  const digits = km < 10 ? 1 : 0;
  return `${new Intl.NumberFormat(currentLocale(), { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(km)} km`;
}

/** « 1 240 m » */
export function formatMeters(meters: number): string {
  return `${new Intl.NumberFormat(currentLocale()).format(Math.round(meters))} m`;
}

/** « 45 min », « 3 h 20 », « 2 h » */
export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${String(rest).padStart(2, "0")}`;
}

export const DIFFICULTY_LABELS: Record<RouteDifficulty, string> = {
  EASY: "Facile",
  MODERATE: "Modéré",
  HARD: "Difficile",
  VERY_HARD: "Très difficile",
};

export const DIFFICULTY_OPTIONS: RouteDifficulty[] = ["EASY", "MODERATE", "HARD", "VERY_HARD"];

export const TERRAIN_LABELS: Record<keyof RouteTerrain, string> = {
  paved: "Route",
  unpaved: "Chemin",
  path: "Sentier",
  unknown: "Non renseigné",
};

/** Terrain majoritaire (≥ 50 %), ou null s'il est mixte ou inconnu. */
export function mainTerrain(terrain: RouteTerrain | null): TerrainKey | null {
  if (!terrain) return null;
  const keys: TerrainKey[] = ["paved", "unpaved", "path"];
  return keys.find((key) => terrain[key] >= 50) ?? null;
}

/** Attribution d'un tracé généré, dans la langue du membre. */
export function generatedAttribution(): string {
  return `© openrouteservice.org by HeiGIT · © ${t("contributeurs OpenStreetMap")}`;
}

export function routeTypeLabel(isLoop: boolean): string {
  return isLoop ? t("Boucle") : t("Aller simple");
}

/**
 * Phrase d'une instruction de guidage, dans la langue du membre.
 * Codes openrouteservice : 0 gauche, 1 droite, 2/3 serré, 4/5 légèrement,
 * 6 tout droit, 7 rond-point, 8 sortie de rond-point, 9 demi-tour,
 * 10 arrivée, 11 départ, 12/13 rester à gauche/droite.
 */
export function instructionText(instruction: RouteInstruction): string {
  const name = instruction.name;
  const on = (withName: string, withoutName: string) => (name ? t(withName, { name }) : t(withoutName));
  switch (instruction.type) {
    case 0:
      return on("Tourne à gauche sur {{name}}", "Tourne à gauche");
    case 1:
      return on("Tourne à droite sur {{name}}", "Tourne à droite");
    case 2:
      return on("Tourne franchement à gauche sur {{name}}", "Tourne franchement à gauche");
    case 3:
      return on("Tourne franchement à droite sur {{name}}", "Tourne franchement à droite");
    case 4:
      return on("Tourne légèrement à gauche sur {{name}}", "Tourne légèrement à gauche");
    case 5:
      return on("Tourne légèrement à droite sur {{name}}", "Tourne légèrement à droite");
    case 6:
      return on("Continue tout droit sur {{name}}", "Continue tout droit");
    case 7:
      return instruction.exit
        ? t("Au rond-point, prends la sortie n° {{exit}}", { exit: instruction.exit })
        : t("Entre dans le rond-point");
    case 8:
      return on("Sors du rond-point sur {{name}}", "Sors du rond-point");
    case 9:
      return t("Fais demi-tour");
    case 10:
      return t("Arrivée");
    case 11:
      return on("Pars sur {{name}}", "Départ");
    case 12:
      return on("Reste à gauche sur {{name}}", "Reste à gauche");
    case 13:
      return on("Reste à droite sur {{name}}", "Reste à droite");
    default:
      return on("Continue sur {{name}}", "Continue");
  }
}

const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

function haversineM([lon1, lat1]: LngLat, [lon2, lat2]: LngLat): number {
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Point situé à `fraction` (0 à 1) de la longueur du tracé, pour relier le
 * survol du profil altimétrique à la carte.
 */
export function pointAlong(coordinates: LngLat[], fraction: number): LngLat | null {
  if (coordinates.length < 2) return coordinates[0] ?? null;
  const segments: number[] = [];
  let total = 0;
  for (let i = 1; i < coordinates.length; i++) {
    const length = haversineM(coordinates[i - 1]!, coordinates[i]!);
    segments.push(length);
    total += length;
  }
  let remaining = Math.min(1, Math.max(0, fraction)) * total;
  for (let i = 0; i < segments.length; i++) {
    const length = segments[i]!;
    if (remaining <= length || i === segments.length - 1) {
      const ratio = length > 0 ? Math.min(1, remaining / length) : 0;
      const [x1, y1] = coordinates[i]!;
      const [x2, y2] = coordinates[i + 1]!;
      return [x1 + (x2 - x1) * ratio, y1 + (y2 - y1) * ratio];
    }
    remaining -= length;
  }
  return null;
}
