import type { ElevationProfile, LngLat } from "../db/schema.js";
import { buildProfile, decimate, elevationGain, lineLengthM } from "../utils/routeMetrics.js";

/**
 * ALTIMÉTRIE — service de calcul altimétrique de l'IGN (Géoplateforme).
 * Doc : https://cartes.gouv.fr/aide/fr/guides-utilisateur/utiliser-les-services-de-la-geoplateforme/calcul-altimetrique/
 *
 * Sans clé. Limites : 5 000 points par requête, 5 requêtes/s par adresse IP
 * (au-delà : 429 et blocage 5 s). Les débuts d'appels sont donc espacés d'un
 * intervalle minimal, partagé par tout le processus (import et générateur).
 *
 * Couverture : France (RGE ALTI). Hors couverture l'IGN renvoie -99999 : le
 * profil est alors considéré comme indisponible, jamais complété ou inventé.
 */

const ELEVATION_LINE_URL =
  process.env.IGN_ELEVATION_URL ?? "https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevationLine.json";
const RESOURCE = "ign_rge_alti_wld";
export const ELEVATION_SOURCE = "IGN RGE ALTI®";

const MAX_POINTS = 5000;
/** Un point d'altitude tous les ~25 m le long du tracé. */
const SAMPLE_SPACING_M = 25;
const MIN_INTERVAL_MS = 250;
const TIMEOUT_MS = 20_000;
const NO_DATA = -99999;

export interface RouteElevation {
  ascentM: number;
  descentM: number;
  minAltitudeM: number;
  maxAltitudeM: number;
  profile: ElevationProfile;
  source: string;
}

interface ElevationLineResponse {
  elevations?: { lon: number; lat: number; z: number }[];
}

let nextSlot = 0;

/**
 * Espace les DÉBUTS d'appels d'au moins MIN_INTERVAL_MS (≤ 4 par seconde),
 * sans attendre la réponse du précédent : plusieurs profils peuvent être
 * calculés en parallèle (l'IGN met 1 à 5 s à répondre).
 */
async function throttled<T>(task: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const slot = Math.max(now, nextSlot);
  nextSlot = slot + MIN_INTERVAL_MS;
  if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
  return task();
}

async function callElevationLine(points: LngLat[], sampling: number): Promise<ElevationLineResponse> {
  const body = JSON.stringify({
    lon: points.map(([lon]) => lon.toFixed(6)).join("|"),
    lat: points.map(([, lat]) => lat.toFixed(6)).join("|"),
    resource: RESOURCE,
    delimiter: "|",
    sampling,
    profile_mode: "simple",
    indent: "false",
    measures: "false",
    zonly: "false",
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await throttled(() =>
      fetch(ELEVATION_LINE_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    );
    // Trop de requêtes : l'IGN bloque 5 s, on réessaie une fois après.
    if (response.status === 429 && attempt === 0) {
      await new Promise((resolve) => setTimeout(resolve, 5500));
      continue;
    }
    if (!response.ok) throw new Error(`IGN altimétrie : HTTP ${response.status}`);
    return (await response.json()) as ElevationLineResponse;
  }
  throw new Error("IGN altimétrie : trop de requêtes");
}

export const ElevationService = {
  /**
   * Profil et dénivelés d'un tracé. Renvoie null si l'IGN ne couvre pas tout
   * le tracé (hors de France) ; lève une erreur si le service est injoignable.
   */
  async profile(coordinates: LngLat[]): Promise<RouteElevation | null> {
    if (coordinates.length < 2) return null;
    const lengthM = lineLengthM(coordinates);
    const sampling = Math.min(MAX_POINTS, Math.max(2, Math.ceil(lengthM / SAMPLE_SPACING_M)));
    const data = await callElevationLine(decimate(coordinates, MAX_POINTS), sampling);
    const elevations = data.elevations ?? [];
    if (elevations.some((point) => point.z <= NO_DATA)) return null;
    return ElevationService.fromPoints(elevations, ELEVATION_SOURCE);
  },

  /**
   * Profil à partir d'altitudes déjà connues (ex. tracé 3D renvoyé par
   * openrouteservice, issu de SRTM) : sert de repli quand l'IGN ne répond pas.
   * La source est conservée pour être affichée telle quelle.
   */
  fromPoints(elevations: { lon: number; lat: number; z: number }[], source: string): RouteElevation | null {
    if (elevations.length < 2) return null;
    const altitudes = elevations.map((point) => point.z);
    const { ascent, descent } = elevationGain(altitudes);
    return {
      ascentM: ascent,
      descentM: descent,
      minAltitudeM: Math.round(Math.min(...altitudes)),
      maxAltitudeM: Math.round(Math.max(...altitudes)),
      profile: buildProfile(elevations),
      source,
    };
  },
};
