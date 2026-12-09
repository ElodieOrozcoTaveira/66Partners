/**
 * Calculs sur les parcours : distances, dénivelés, difficulté et durée
 * ESTIMÉES. Fonctions pures (aucun appel réseau), testées dans
 * tests/unit/routeMetrics.test.ts.
 *
 * Règles affichées aux membres comme des estimations, jamais comme des
 * cotations officielles : elles sont documentées ici pour pouvoir être
 * expliquées et ajustées.
 */
import type { ElevationProfile, LngLat, RouteTerrain } from "../db/schema.js";

export type RouteDifficulty = "EASY" | "MODERATE" | "HARD" | "VERY_HARD";
export type SportLevel = "BEGINNER" | "INTERMEDIATE" | "ADVANCED" | "EXPERT";

/** Famille de calcul d'un sport (allure, effort du dénivelé). */
export type RouteActivityKind = "HIKING" | "RUNNING" | "ROAD_CYCLING" | "MTB";

/** Nom en base (`sports.name`) → famille de calcul. */
export const SPORT_ACTIVITY_KIND: Record<string, RouteActivityKind> = {
  Randonnée: "HIKING",
  Marche: "HIKING",
  Running: "RUNNING",
  Trail: "RUNNING",
  Cyclisme: "ROAD_CYCLING",
  Gravel: "ROAD_CYCLING",
  VTT: "MTB",
};

const EARTH_RADIUS_M = 6_371_008.8;
const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

/** Distance à vol d'oiseau (haversine), en mètres. */
export function haversineM([lon1, lat1]: LngLat, [lon2, lat2]: LngLat): number {
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Longueur d'une ligne, en mètres. */
export function lineLengthM(coordinates: LngLat[]): number {
  let total = 0;
  for (let i = 1; i < coordinates.length; i++) total += haversineM(coordinates[i - 1]!, coordinates[i]!);
  return total;
}

/** Garde au plus `max` points, répartis régulièrement (premier et dernier inclus). */
export function decimate<T>(items: T[], max: number): T[] {
  if (items.length <= max) return items;
  const result: T[] = [];
  const step = (items.length - 1) / (max - 1);
  for (let i = 0; i < max; i++) result.push(items[Math.round(i * step)]!);
  return result;
}

/** Seuil (m) en dessous duquel une variation d'altitude est traitée comme du bruit. */
export const ELEVATION_NOISE_THRESHOLD_M = 3;

/**
 * Dénivelés positif et négatif cumulés, avec un seuil d'hystérésis : une
 * montée ou une descente n'est comptée qu'une fois la variation supérieure au
 * seuil, pour ne pas additionner le bruit du modèle de terrain.
 */
export function elevationGain(altitudes: number[], threshold = ELEVATION_NOISE_THRESHOLD_M) {
  let ascent = 0;
  let descent = 0;
  let reference = altitudes[0];
  if (reference === undefined) return { ascent: 0, descent: 0 };
  for (const altitude of altitudes) {
    const delta = altitude - reference;
    if (delta >= threshold) {
      ascent += delta;
      reference = altitude;
    } else if (delta <= -threshold) {
      descent -= delta;
      reference = altitude;
    }
  }
  return { ascent: Math.round(ascent), descent: Math.round(descent) };
}

/** Nombre de points du profil enregistré (suffisant pour un graphique). */
export const PROFILE_POINTS = 200;

/**
 * Profil [distance cumulée (m), altitude (m)] à partir de points altimétrés,
 * réduit à PROFILE_POINTS points.
 */
export function buildProfile(points: { lon: number; lat: number; z: number }[]): ElevationProfile {
  let distance = 0;
  const profile: ElevationProfile = points.map((point, index) => {
    if (index > 0) {
      const previous = points[index - 1]!;
      distance += haversineM([previous.lon, previous.lat], [point.lon, point.lat]);
    }
    return [Math.round(distance), Math.round(point.z * 10) / 10];
  });
  return decimate(profile, PROFILE_POINTS);
}

/**
 * « Kilomètres-effort » : distance + équivalent du dénivelé positif. Pour la
 * marche et la course, 100 m de D+ ≈ 1 km (règle usuelle en trail) ; à vélo
 * le dénivelé pèse plus lourd par rapport à la distance parcourue.
 */
function effortKm(kind: RouteActivityKind, distanceM: number, ascentM: number): number {
  const km = distanceM / 1000;
  switch (kind) {
    case "HIKING":
    case "RUNNING":
      return km + ascentM / 100;
    case "MTB":
      return km + ascentM / 40;
    case "ROAD_CYCLING":
      return km + ascentM / 50;
  }
}

/** Bornes hautes (km-effort) de EASY, MODERATE et HARD ; au-delà : VERY_HARD. */
const DIFFICULTY_THRESHOLDS: Record<RouteActivityKind, [number, number, number]> = {
  HIKING: [10, 20, 32],
  RUNNING: [12, 25, 42],
  MTB: [25, 45, 70],
  ROAD_CYCLING: [45, 90, 140],
};

/**
 * Difficulté estimée. Null sans dénivelé connu : la distance seule sous-
 * estimerait les parcours de montagne.
 */
export function estimateDifficulty(
  kind: RouteActivityKind,
  distanceM: number,
  ascentM: number | null
): RouteDifficulty | null {
  if (ascentM === null) return null;
  const effort = effortKm(kind, distanceM, ascentM);
  const [easy, moderate, hard] = DIFFICULTY_THRESHOLDS[kind];
  if (effort <= easy) return "EASY";
  if (effort <= moderate) return "MODERATE";
  if (effort <= hard) return "HARD";
  return "VERY_HARD";
}

/** Allure de course (min/km sur le plat) selon le niveau. */
const RUNNING_PACE_MIN_PER_KM: Record<SportLevel, number> = {
  BEGINNER: 7.5,
  INTERMEDIATE: 6,
  ADVANCED: 5,
  EXPERT: 4.25,
};

/** Vitesse à plat (km/h) et vitesse ascensionnelle (m/h) à vélo. */
const CYCLING_PACE: Record<"ROAD_CYCLING" | "MTB", Record<SportLevel, { speed: number; climb: number }>> = {
  ROAD_CYCLING: {
    BEGINNER: { speed: 18, climb: 500 },
    INTERMEDIATE: { speed: 23, climb: 700 },
    ADVANCED: { speed: 27, climb: 900 },
    EXPERT: { speed: 31, climb: 1100 },
  },
  MTB: {
    BEGINNER: { speed: 10, climb: 400 },
    INTERMEDIATE: { speed: 13, climb: 500 },
    ADVANCED: { speed: 16, climb: 650 },
    EXPERT: { speed: 19, climb: 800 },
  },
};

/**
 * Durée indicative, en minutes.
 * - Randonnée : méthode DIN 33466 (4 km/h, 300 m/h en montée, 500 m/h en
 *   descente ; la plus grande des deux durées + la moitié de l'autre).
 * - Course : km-effort × allure du niveau.
 * - Vélo : distance / vitesse à plat + D+ / vitesse ascensionnelle.
 * Sans dénivelé connu, il est compté comme nul (la durée est alors un minimum).
 */
export function estimateDurationMinutes(
  kind: RouteActivityKind,
  distanceM: number,
  ascentM: number | null,
  descentM: number | null,
  level: SportLevel = "INTERMEDIATE"
): number {
  const km = distanceM / 1000;
  const up = ascentM ?? 0;
  const down = descentM ?? 0;
  let hours: number;
  switch (kind) {
    case "HIKING": {
      const horizontal = km / 4;
      const vertical = up / 300 + down / 500;
      hours = Math.max(horizontal, vertical) + Math.min(horizontal, vertical) / 2;
      break;
    }
    case "RUNNING":
      hours = ((km + up / 100) * RUNNING_PACE_MIN_PER_KM[level]) / 60;
      break;
    case "ROAD_CYCLING":
    case "MTB": {
      const { speed, climb } = CYCLING_PACE[kind][level];
      hours = km / speed + up / climb;
      break;
    }
  }
  // Arrondi aux 5 minutes : une précision plus fine serait trompeuse.
  return Math.max(5, Math.round((hours * 60) / 5) * 5);
}

/** Catégorie de terrain d'une voie OSM, d'après ses tags surface/highway. */
export type TerrainCategory = keyof RouteTerrain;

const PAVED_SURFACES = new Set([
  "asphalt", "paved", "concrete", "concrete:plates", "concrete:lanes", "paving_stones", "sett", "chipseal",
  "metal", "wood",
]);
const UNPAVED_SURFACES = new Set([
  "unpaved", "compacted", "fine_gravel", "gravel", "pebblestone", "dirt", "earth", "ground", "grass", "sand",
  "mud", "rock", "stone", "woodchips",
]);
const ROAD_HIGHWAYS = new Set([
  "primary", "primary_link", "secondary", "secondary_link", "tertiary", "tertiary_link", "unclassified",
  "residential", "living_street", "service", "pedestrian", "cycleway",
]);
const PATH_HIGHWAYS = new Set(["path", "footway", "bridleway", "steps", "via_ferrata"]);

/**
 * La surface déclarée prime ; à défaut, le type de voie (une route sans
 * surface déclarée est goudronnée dans l'immense majorité des cas en France,
 * une piste « track » est non revêtue, un « path » est un sentier).
 */
export function classifyTerrain(tags: Record<string, string>): TerrainCategory {
  const surface = tags.surface;
  if (surface && PAVED_SURFACES.has(surface)) return "paved";
  if (surface && UNPAVED_SURFACES.has(surface)) {
    return tags.highway && PATH_HIGHWAYS.has(tags.highway) ? "path" : "unpaved";
  }
  const highway = tags.highway;
  if (!highway) return "unknown";
  if (ROAD_HIGHWAYS.has(highway)) return "paved";
  if (highway === "track") return "unpaved";
  if (PATH_HIGHWAYS.has(highway)) return "path";
  return "unknown";
}

/*
 * Terrain d'un tracé openrouteservice, à partir des « extra_info » surface et
 * waytype : listes [indice de début, indice de fin, code] sur les points du
 * tracé. Codes : https://giscience.github.io/openrouteservice/api-reference/endpoints/directions/extra-info/
 * Même logique que classifyTerrain : la surface prime, sinon le type de voie.
 */
const ORS_PAVED_SURFACES = new Set([1, 3, 4, 5, 6, 7, 14]);
const ORS_UNPAVED_SURFACES = new Set([2, 8, 9, 10, 11, 12, 13, 15, 16, 17, 18]);
const ORS_ROAD_WAYTYPES = new Set([1, 2, 3, 6]);
const ORS_PATH_WAYTYPES = new Set([4, 7, 8]);
const ORS_TRACK_WAYTYPE = 5;

export type OrsExtraValues = [number, number, number][];

function orsCodeAt(values: OrsExtraValues, index: number): number {
  for (const [from, to, code] of values) if (index >= from && index < to) return code;
  return 0;
}

export function orsTerrainCategory(surface: number, waytype: number): TerrainCategory {
  if (ORS_PAVED_SURFACES.has(surface)) return "paved";
  if (ORS_UNPAVED_SURFACES.has(surface)) return ORS_PATH_WAYTYPES.has(waytype) ? "path" : "unpaved";
  if (ORS_ROAD_WAYTYPES.has(waytype)) return "paved";
  if (waytype === ORS_TRACK_WAYTYPE) return "unpaved";
  if (ORS_PATH_WAYTYPES.has(waytype)) return "path";
  return "unknown";
}

export function terrainFromOrsExtras(
  coordinates: LngLat[],
  surface: OrsExtraValues,
  waytype: OrsExtraValues
): RouteTerrain {
  const lengths: Record<TerrainCategory, number> = { paved: 0, unpaved: 0, path: 0, unknown: 0 };
  for (let i = 0; i < coordinates.length - 1; i += 1) {
    const category = orsTerrainCategory(orsCodeAt(surface, i), orsCodeAt(waytype, i));
    lengths[category] += haversineM(coordinates[i]!, coordinates[i + 1]!);
  }
  return terrainPercentages(lengths);
}

/** Longueurs par catégorie → pourcentages entiers (total 100, ou tout « unknown »). */
export function terrainPercentages(lengths: Record<TerrainCategory, number>): RouteTerrain {
  const total = lengths.paved + lengths.unpaved + lengths.path + lengths.unknown;
  if (total <= 0) return { paved: 0, unpaved: 0, path: 0, unknown: 100 };
  const paved = Math.round((lengths.paved / total) * 100);
  const unpaved = Math.round((lengths.unpaved / total) * 100);
  const path = Math.round((lengths.path / total) * 100);
  return { paved, unpaved, path, unknown: Math.max(0, 100 - paved - unpaved - path) };
}

/*
 * Sports DÉDUITS d'un itinéraire de randonnée (OSM n'étiquette presque jamais
 * les parcours de course) : affichés comme une estimation, « convient aussi
 * à… ». Règles validées le 2026-12-09.
 * - Trail : itinéraire de randonnée de 3 à 50 km.
 * - Running : 2 à 21 km, dénivelé connu ≤ 20 m par km, au plus 30 % de
 *   sentier et terrain renseigné sur au moins la moitié de la distance.
 */
export const DERIVED_TRAIL_KM: [number, number] = [3, 50];
export const DERIVED_RUNNING_KM: [number, number] = [2, 21];
export const DERIVED_RUNNING_MAX_ASCENT_PER_KM = 20;
export const DERIVED_RUNNING_MAX_PATH_PERCENT = 30;

export function derivedSportNames(
  sportNames: string[],
  metrics: { distanceM: number; ascentM: number | null; terrain: RouteTerrain | null }
): string[] {
  if (!sportNames.includes("Randonnée")) return [];
  const km = metrics.distanceM / 1000;
  const derived: string[] = [];
  if (km >= DERIVED_TRAIL_KM[0] && km <= DERIVED_TRAIL_KM[1]) derived.push("Trail");
  const terrain = metrics.terrain;
  if (
    km >= DERIVED_RUNNING_KM[0] &&
    km <= DERIVED_RUNNING_KM[1] &&
    metrics.ascentM !== null &&
    metrics.ascentM / km <= DERIVED_RUNNING_MAX_ASCENT_PER_KM &&
    terrain !== null &&
    terrain.unknown < 50 &&
    terrain.path <= DERIVED_RUNNING_MAX_PATH_PERCENT
  ) {
    derived.push("Running");
  }
  return derived.filter((name) => !sportNames.includes(name));
}
