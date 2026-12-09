import type { LngLat, RouteInstruction } from "../db/schema.js";
import type { OrsExtraValues } from "../utils/routeMetrics.js";

/**
 * OPENROUTESERVICE (HeiGIT) — calcul d'itinéraires pour le générateur.
 * Doc : https://giscience.github.io/openrouteservice/api-reference/endpoints/directions/
 *
 * La clé (ORS_API_KEY) reste côté serveur : le site n'appelle jamais ORS.
 * Offre gratuite : 2 000 calculs d'itinéraire par jour et 40 par minute, d'où
 * le budget quotidien et le cache du générateur (route.generation.services.ts).
 */

const ORS_URL = process.env.ORS_API_URL ?? "https://api.heigit.org/openrouteservice";
const TIMEOUT_MS = 25_000;

export type OrsProfile = "foot-walking" | "foot-hiking" | "cycling-regular" | "cycling-road" | "cycling-mountain";

export class OrsError extends Error {
  constructor(
    message: string,
    /** Code d'erreur ORS (2009 : aucun itinéraire, 2010 : point introuvable…) ou statut HTTP. */
    public orsCode: number | null,
    public httpStatus: number | null
  ) {
    super(message);
    this.name = "OrsError";
  }
}

export interface OrsRouteRequest {
  profile: OrsProfile;
  /** Départ seul pour une boucle ; départ puis arrivée sinon. */
  coordinates: LngLat[];
  roundTrip?: { lengthM: number; seed: number };
  /** 0 (débutant) à 3 (pro), profils vélo seulement. */
  steepnessDifficulty?: number | undefined;
}

export interface OrsRoute {
  coordinates: LngLat[];
  /** Altitudes ORS (SRTM), alignées sur coordinates ; null si absentes. */
  altitudes: number[] | null;
  distanceM: number;
  surface: OrsExtraValues;
  waytype: OrsExtraValues;
  instructions: RouteInstruction[];
}

interface OrsStep {
  type: number;
  name?: string;
  distance: number;
  way_points: [number, number];
  exit_number?: number;
}

interface OrsResponse {
  features?: {
    geometry: { coordinates: [number, number, number?][] };
    properties: {
      summary: { distance?: number };
      segments?: { steps?: OrsStep[] }[];
      extras?: { surface?: { values: OrsExtraValues }; waytype?: { values: OrsExtraValues } };
    };
  }[];
  error?: { code?: number; message?: string } | string;
}

export function isOrsConfigured(): boolean {
  return !!process.env.ORS_API_KEY;
}

/** "-" ou nom vide : voie sans nom. */
function streetName(name: string | undefined): string | null {
  const trimmed = name?.trim();
  return trimmed && trimmed !== "-" ? trimmed : null;
}

export const OrsService = {
  async route(request: OrsRouteRequest): Promise<OrsRoute> {
    const apiKey = process.env.ORS_API_KEY;
    if (!apiKey) throw new OrsError("ORS_API_KEY absente", null, null);

    const isCycling = request.profile.startsWith("cycling-");
    const options: Record<string, unknown> = {
      avoid_features: isCycling ? ["ferries", "fords", "steps"] : ["ferries", "fords"],
    };
    if (request.roundTrip) {
      options.round_trip = { length: request.roundTrip.lengthM, points: 3, seed: request.roundTrip.seed };
    }
    if (isCycling && request.steepnessDifficulty !== undefined) {
      options.profile_params = { weightings: { steepness_difficulty: request.steepnessDifficulty } };
    }

    const response = await fetch(`${ORS_URL}/v2/directions/${request.profile}/geojson`, {
      method: "POST",
      headers: { Authorization: apiKey, "Content-Type": "application/json", Accept: "application/geo+json" },
      body: JSON.stringify({
        coordinates: request.coordinates,
        elevation: true,
        instructions: true,
        // Les phrases ne sont pas conservées (seuls type, nom et distance) :
        // la langue demandée ici n'a donc pas d'importance.
        language: "en",
        extra_info: ["surface", "waytype"],
        options,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    const data = (await response.json().catch(() => ({}))) as OrsResponse;
    if (!response.ok) {
      const error: { code?: number; message?: string } =
        typeof data.error === "object" ? data.error : data.error ? { message: data.error } : {};
      throw new OrsError(
        `openrouteservice : HTTP ${response.status}${error.message ? ` — ${error.message}` : ""}`,
        error.code ?? null,
        response.status
      );
    }

    const feature = data.features?.[0];
    if (!feature || feature.geometry.coordinates.length < 2) {
      throw new OrsError("openrouteservice : réponse sans tracé", 2009, response.status);
    }
    const points = feature.geometry.coordinates;
    const coordinates = points.map(([lon, lat]) => [lon, lat] as LngLat);
    const altitudes = points.every((point) => typeof point[2] === "number")
      ? points.map((point) => point[2] as number)
      : null;
    const instructions: RouteInstruction[] = (feature.properties.segments ?? [])
      .flatMap((segment) => segment.steps ?? [])
      .map((step) => ({
        type: step.type,
        name: streetName(step.name),
        distanceM: Math.round(step.distance),
        at: step.way_points[0],
        ...(step.exit_number ? { exit: step.exit_number } : {}),
      }));

    return {
      coordinates,
      altitudes,
      distanceM: Math.round(feature.properties.summary.distance ?? 0),
      surface: feature.properties.extras?.surface?.values ?? [],
      waytype: feature.properties.extras?.waytype?.values ?? [],
      instructions,
    };
  },
};
