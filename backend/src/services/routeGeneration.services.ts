import "dotenv/config";
import { createHash } from "node:crypto";
import { and, desc, eq, gt, gte, isNotNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import {
  routeGenerations,
  routes,
  routeSports,
  sports,
  territories,
  userSports,
  type GeneratedRouteResult,
  type LngLat,
} from "../db/schema.js";
import {
  estimateDifficulty,
  estimateDurationMinutes,
  haversineM,
  SPORT_ACTIVITY_KIND,
  terrainFromOrsExtras,
  type RouteActivityKind,
  type RouteDifficulty,
  type SportLevel,
} from "../utils/routeMetrics.js";
import type { RouteGenerateInput, RouteSaveInput } from "../validations/route.validations.js";
import { CommuneService } from "./commune.services.js";
import { ElevationService } from "./elevation.services.js";
import { isOrsConfigured, OrsError, OrsService, type OrsProfile, type OrsRoute } from "./ors.services.js";
import { GPX_ATTRIBUTION, RouteError } from "./route.services.js";
import { buildGpx, gpxFileName } from "../utils/gpx.js";

const db = drizzle(process.env.DATABASE_URL!);

/**
 * GÉNÉRATEUR DE PARCOURS (openrouteservice).
 *
 * Un parcours généré est un CALCUL : il n'est jamais présenté comme vérifié ou
 * balisé. Il n'est enregistré (PRIVATE, dans « Mes parcours ») que si le
 * membre le demande, et uniquement à partir d'une génération faite par le
 * serveur (le site ne peut pas envoyer sa propre géométrie).
 *
 * Coûts maîtrisés par :
 * - un cache : mêmes paramètres (départ arrondi à ~10 m) → même tracé, sans appel ;
 * - un quota par membre et par jour (ROUTE_GENERATIONS_PER_USER_DAY) ;
 * - un budget global quotidien d'appels ORS (ROUTE_GENERATIONS_GLOBAL_DAY),
 *   sous la limite de l'offre gratuite (2 000/jour).
 */

/** Sport (nom en base) → profil de calcul ORS. Les autres sports ne sont pas générables. */
export const SPORT_ORS_PROFILE: Record<string, OrsProfile> = {
  Randonnée: "foot-hiking",
  Trail: "foot-hiking",
  Marche: "foot-walking",
  Running: "foot-walking",
  Cyclisme: "cycling-road",
  Gravel: "cycling-regular",
  VTT: "cycling-mountain",
};

/** Bornes de distance (km) par famille de sport. */
export const GENERATION_DISTANCE_KM: Record<RouteActivityKind, [number, number]> = {
  HIKING: [1, 40],
  RUNNING: [1, 50],
  MTB: [3, 80],
  ROAD_CYCLING: [5, 100],
};

/** Niveau → préférence de pente ORS (vélo seulement) : 0 Novice … 3 Pro. */
const STEEPNESS_BY_LEVEL: Record<SportLevel, number> = {
  BEGINNER: 0,
  INTERMEDIATE: 1,
  ADVANCED: 2,
  EXPERT: 3,
};

const CACHE_DAYS = 7;
const SRTM_SOURCE = "SRTM (openrouteservice)";
/** Tracé dérivé des données OpenStreetMap (via ORS) : même licence. */
export const GENERATED_LICENSE = "ODbL-1.0";
export const GENERATED_ATTRIBUTION = "© openrouteservice.org by HeiGIT · © contributeurs OpenStreetMap";
/** Aller simple sans arrivée : ratio distance réelle / vol d'oiseau visé. */
const ONE_WAY_DETOUR_RATIO = 1.3;
/** Écart à l'arrivée toléré pour qualifier un tracé de boucle. */
const LOOP_TOLERANCE_M = 150;

function perUserLimit(): number {
  return Number(process.env.ROUTE_GENERATIONS_PER_USER_DAY) || 20;
}

function globalBudget(): number {
  return Number(process.env.ROUTE_GENERATIONS_GLOBAL_DAY) || 1500;
}

export interface GenerationQuota {
  used: number;
  limit: number;
  /** False si la clé ORS manque ou si le budget global du jour est épuisé. */
  available: boolean;
}

export interface GeneratedRoute extends GeneratedRouteResult {
  id: string;
  sport: { id: string; name: string };
  type: "LOOP" | "ONE_WAY";
  requestedDistanceM: number | null;
  variant: number;
  difficulty: RouteDifficulty | null;
  estimatedDurationMin: number;
  durationLevel: SportLevel;
  sourceAttribution: string;
  savedRouteId: string | null;
  quota: GenerationQuota;
}

const round = (value: number, decimals: number) => Number(value.toFixed(decimals));

/** Point à `distanceM` du départ dans la direction `bearingDeg` (sphère). */
export function destinationPoint([lon, lat]: LngLat, bearingDeg: number, distanceM: number): LngLat {
  const radius = 6_371_008.8;
  const delta = distanceM / radius;
  const theta = (bearingDeg * Math.PI) / 180;
  const phi1 = (lat * Math.PI) / 180;
  const lambda1 = (lon * Math.PI) / 180;
  const phi2 = Math.asin(Math.sin(phi1) * Math.cos(delta) + Math.cos(phi1) * Math.sin(delta) * Math.cos(theta));
  const lambda2 =
    lambda1 + Math.atan2(Math.sin(theta) * Math.sin(delta) * Math.cos(phi1), Math.cos(delta) - Math.sin(phi1) * Math.sin(phi2));
  return [round((lambda2 * 180) / Math.PI, 6), round((phi2 * 180) / Math.PI, 6)];
}

/** Erreur ORS → message pour le membre (le détail technique reste dans les logs). */
function toRouteError(error: unknown): RouteError {
  if (error instanceof OrsError) {
    if (error.orsCode === 2009 || error.orsCode === 2010) {
      return new RouteError(
        "Aucun parcours trouvé depuis ce point. Essaie un autre départ ou une autre distance.",
        "GENERATION_NO_ROUTE",
        422
      );
    }
    if (error.orsCode === 2004) {
      return new RouteError("Distance trop grande pour ce calcul", "GENERATION_TOO_LONG", 422);
    }
    if (error.httpStatus === 429) {
      return new RouteError("Trop de demandes en ce moment. Réessaie dans une minute.", "GENERATION_BUSY", 503);
    }
  }
  console.error("Erreur openrouteservice :", error);
  return new RouteError("Le calcul de parcours est indisponible pour le moment", "GENERATION_UNAVAILABLE", 503);
}

async function quotaFor(userId: string): Promise<GenerationQuota> {
  const today = sql`date_trunc('day', now())`;
  const [mine] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(routeGenerations)
    .where(and(eq(routeGenerations.userId, userId), gte(routeGenerations.createdAt, today), gt(routeGenerations.orsCalls, 0)));
  const [all] = await db
    .select({ calls: sql<number>`COALESCE(sum(${routeGenerations.orsCalls}), 0)::int` })
    .from(routeGenerations)
    .where(gte(routeGenerations.createdAt, today));
  return {
    used: mine?.count ?? 0,
    limit: perUserLimit(),
    available: isOrsConfigured() && (all?.calls ?? 0) < globalBudget(),
  };
}

async function userLevel(userId: string, sportId: string): Promise<SportLevel | null> {
  const [row] = await db
    .select({ level: userSports.level })
    .from(userSports)
    .where(and(eq(userSports.userId, userId), eq(userSports.sportId, sportId)));
  return row?.level ?? null;
}

async function loadSport(sportId: string) {
  const [sport] = await db.select({ id: sports.id, name: sports.name }).from(sports).where(eq(sports.id, sportId));
  const profile = sport ? SPORT_ORS_PROFILE[sport.name] : undefined;
  const kind = sport ? SPORT_ACTIVITY_KIND[sport.name] : undefined;
  if (!sport || !profile || !kind) {
    throw new RouteError("Ce sport n'est pas disponible pour la génération de parcours", "GENERATION_SPORT_UNSUPPORTED", 400);
  }
  return { sport, profile, kind };
}

/** Écart accepté entre la distance demandée et celle du tracé (±15 %). */
export const DISTANCE_TOLERANCE = 0.15;
/** Appels ORS au plus pour approcher la distance demandée. */
const DISTANCE_ATTEMPTS = 3;

/**
 * ORS ne respecte la longueur demandée qu'approximativement (une boucle de
 * 6 km peut en faire 12). Tant que l'écart dépasse la tolérance, on redemande
 * en corrigeant la longueur par le rapport demandé / obtenu, et on garde le
 * tracé le plus proche de la demande.
 */
export async function fitDistance(
  requestedM: number,
  attempt: (askedM: number) => Promise<OrsRoute>
): Promise<OrsRoute> {
  let askedM = requestedM;
  let best: OrsRoute | null = null;
  for (let index = 0; index < DISTANCE_ATTEMPTS; index++) {
    let route: OrsRoute;
    try {
      route = await attempt(Math.round(askedM));
    } catch (error) {
      if (best) break; // un tracé existe déjà : on le garde plutôt qu'échouer
      throw error;
    }
    if (!best || Math.abs(route.distanceM - requestedM) < Math.abs(best.distanceM - requestedM)) best = route;
    if (Math.abs(route.distanceM - requestedM) <= requestedM * DISTANCE_TOLERANCE) break;
    askedM = askedM * Math.min(1.6, Math.max(0.4, requestedM / Math.max(route.distanceM, 1)));
  }
  return best!;
}

/** Appels ORS pour une demande ; `calls` compte aussi les essais ratés. */
async function computeRoute(
  params: { profile: OrsProfile; type: "LOOP" | "ONE_WAY"; start: LngLat; end: LngLat | null; distanceM: number | null; steepness: number | undefined; variant: number },
  counter: { calls: number }
): Promise<OrsRoute> {
  const base = { profile: params.profile, steepnessDifficulty: params.steepness };
  if (params.type === "LOOP") {
    return fitDistance(params.distanceM!, (askedM) => {
      counter.calls += 1;
      return OrsService.route({
        ...base,
        coordinates: [params.start],
        roundTrip: { lengthM: askedM, seed: params.variant },
      });
    });
  }
  if (params.end) {
    counter.calls += 1;
    return OrsService.route({ ...base, coordinates: [params.start, params.end] });
  }
  // Aller simple sans arrivée : direction différente à chaque variante (angle
  // d'or), puis un second essai à 90° si aucun chemin n'atteint ce point.
  const bearing = (params.variant * 137.508) % 360;
  let lastError: unknown;
  for (const offset of [0, 90]) {
    try {
      return await fitDistance(params.distanceM!, (askedM) => {
        counter.calls += 1;
        const end = destinationPoint(params.start, (bearing + offset) % 360, askedM / ONE_WAY_DETOUR_RATIO);
        return OrsService.route({ ...base, coordinates: [params.start, end] });
      });
    } catch (error) {
      lastError = error;
      if (!(error instanceof OrsError && (error.orsCode === 2009 || error.orsCode === 2010))) throw error;
    }
  }
  throw lastError;
}

/** Tracé ORS → résultat enregistré (altimétrie IGN, commune, terrain). */
export async function buildResult(route: OrsRoute, type: "LOOP" | "ONE_WAY"): Promise<GeneratedRouteResult> {
  const { coordinates } = route;
  let elevation = null;
  try {
    elevation = await ElevationService.profile(coordinates);
  } catch (error) {
    console.warn("Altimétrie IGN indisponible pour un parcours généré :", (error as Error).message);
  }
  if (!elevation && route.altitudes) {
    elevation = ElevationService.fromPoints(
      coordinates.map(([lon, lat], index) => ({ lon, lat, z: route.altitudes![index]! })),
      SRTM_SOURCE
    );
  }

  let commune = null;
  try {
    commune = await CommuneService.atPoint(coordinates[0]![0], coordinates[0]![1]);
  } catch (error) {
    console.warn("Commune indisponible pour un parcours généré :", (error as Error).message);
  }

  return {
    coordinates,
    distanceM: route.distanceM,
    ascentM: elevation?.ascentM ?? null,
    descentM: elevation?.descentM ?? null,
    minAltitudeM: elevation?.minAltitudeM ?? null,
    maxAltitudeM: elevation?.maxAltitudeM ?? null,
    elevationProfile: elevation?.profile ?? null,
    elevationSource: elevation?.source ?? null,
    terrain: terrainFromOrsExtras(coordinates, route.surface, route.waytype),
    instructions: route.instructions,
    isLoop:
      type === "LOOP" && haversineM(coordinates[0]!, coordinates[coordinates.length - 1]!) <= LOOP_TOLERANCE_M,
    startCity: commune?.name ?? null,
    startInseeCode: commune?.inseeCode ?? null,
    departmentCode: commune?.departmentCode ?? null,
  };
}

type GenerationRow = typeof routeGenerations.$inferSelect;

function toGeneratedRoute(
  row: GenerationRow & { result: GeneratedRouteResult },
  sport: { id: string; name: string },
  kind: RouteActivityKind,
  level: SportLevel,
  quota: GenerationQuota
): GeneratedRoute {
  const params = row.params as { type: "LOOP" | "ONE_WAY"; distanceM: number | null; variant: number };
  const result = row.result;
  return {
    ...result,
    id: row.id,
    sport,
    type: params.type,
    requestedDistanceM: params.distanceM,
    variant: params.variant,
    difficulty: estimateDifficulty(kind, result.distanceM, result.ascentM),
    estimatedDurationMin: estimateDurationMinutes(kind, result.distanceM, result.ascentM, result.descentM, level),
    durationLevel: level,
    sourceAttribution: GENERATED_ATTRIBUTION,
    savedRouteId: row.savedRouteId,
    quota,
  };
}

/** Demandes de génération gardées 30 jours (cache 7 jours, quotas du jour) : le départ peut être le domicile. */
export const GENERATION_RETENTION_DAYS = 30;

export const RouteGenerationService = {
  quota: quotaFor,

  /** Supprime les demandes de plus de 30 jours (les parcours enregistrés restent). */
  async purgeOld(): Promise<number> {
    const deleted = await db
      .delete(routeGenerations)
      .where(sql`${routeGenerations.createdAt} < now() - make_interval(days => ${GENERATION_RETENTION_DAYS})`)
      .returning({ id: routeGenerations.id });
    return deleted.length;
  },

  async generate(userId: string, input: RouteGenerateInput): Promise<GeneratedRoute> {
    const { sport, profile, kind } = await loadSport(input.sportId);
    const level = input.level ?? (await userLevel(userId, sport.id)) ?? "INTERMEDIATE";

    const start: LngLat = [round(input.start.lng, 4), round(input.start.lat, 4)];
    const end: LngLat | null = input.end ? [round(input.end.lng, 4), round(input.end.lat, 4)] : null;
    const [minKm, maxKm] = GENERATION_DISTANCE_KM[kind];
    let distanceM: number | null = null;
    if (end) {
      if (haversineM(start, end) > maxKm * 1000) {
        throw new RouteError("L'arrivée est trop loin du départ pour ce sport", "GENERATION_TOO_LONG", 422);
      }
    } else {
      const km = input.distanceKm!;
      if (km < minKm || km > maxKm) {
        throw new RouteError("Distance hors des limites pour ce sport", "GENERATION_DISTANCE_RANGE", 422);
      }
      distanceM = Math.round(km * 10) * 100;
    }

    const params = {
      profile,
      type: input.type,
      start,
      end,
      distanceM,
      steepness: profile.startsWith("cycling-") ? STEEPNESS_BY_LEVEL[level] : undefined,
      variant: input.variant,
    };
    // « fit » : version du calcul ; les anciens résultats en cache (distance non
    // corrigée) ne sont plus resservis.
    const paramsHash = createHash("sha256").update(JSON.stringify({ ...params, fit: 2 })).digest("hex");

    // Cache : même demande déjà calculée récemment (par n'importe quel membre).
    const [cached] = await db
      .select({ result: routeGenerations.result })
      .from(routeGenerations)
      .where(
        and(
          eq(routeGenerations.paramsHash, paramsHash),
          isNotNull(routeGenerations.result),
          gte(routeGenerations.createdAt, sql`now() - make_interval(days => ${CACHE_DAYS})`)
        )
      )
      .orderBy(desc(routeGenerations.createdAt))
      .limit(1);

    if (cached?.result) {
      const [row] = await db
        .insert(routeGenerations)
        .values({ userId, sportId: sport.id, params, paramsHash, orsCalls: 0, result: cached.result })
        .returning();
      return toGeneratedRoute(row as GenerationRow & { result: GeneratedRouteResult }, sport, kind, level, await quotaFor(userId));
    }

    const quota = await quotaFor(userId);
    if (!isOrsConfigured()) {
      throw new RouteError("Le calcul de parcours est indisponible pour le moment", "GENERATION_UNAVAILABLE", 503);
    }
    if (quota.used >= quota.limit) {
      throw new RouteError(
        "Tu as atteint ta limite de parcours générés pour aujourd'hui. Reviens demain !",
        "GENERATION_QUOTA_REACHED",
        429
      );
    }
    if (!quota.available) {
      throw new RouteError(
        "Le générateur a atteint sa limite du jour. Reviens demain !",
        "GENERATION_BUDGET_REACHED",
        503
      );
    }

    const counter = { calls: 0 };
    let result: GeneratedRouteResult;
    try {
      result = await buildResult(await computeRoute(params, counter), input.type);
    } catch (error) {
      const routeError = error instanceof RouteError ? error : toRouteError(error);
      await db.insert(routeGenerations).values({
        userId,
        sportId: sport.id,
        params,
        paramsHash,
        orsCalls: counter.calls,
        errorCode: routeError.code,
      });
      throw routeError;
    }

    const [row] = await db
      .insert(routeGenerations)
      .values({ userId, sportId: sport.id, params, paramsHash, orsCalls: counter.calls, result })
      .returning();
    return toGeneratedRoute(
      row as GenerationRow & { result: GeneratedRouteResult },
      sport,
      kind,
      level,
      { ...quota, used: quota.used + 1 }
    );
  },

  /**
   * GPX d'une génération du membre, sans obligation de l'enregistrer d'abord
   * (pour l'importer dans Strava ou sur une montre). Nom : celui choisi par
   * le membre, sinon un nom générique.
   */
  async gpx(userId: string, generationId: string, name?: string): Promise<{ fileName: string; content: string }> {
    const [generation] = await db
      .select({ result: routeGenerations.result })
      .from(routeGenerations)
      .where(and(eq(routeGenerations.id, generationId), eq(routeGenerations.userId, userId)));
    if (!generation?.result) {
      throw new RouteError("Parcours généré introuvable", "GENERATION_NOT_FOUND", 404);
    }
    const title = name?.trim().slice(0, 200) || "Parcours 66Partners";
    return {
      fileName: gpxFileName(title),
      content: buildGpx({
        name: title,
        coordinates: generation.result.coordinates,
        attribution: GPX_ATTRIBUTION.GENERATED,
      }),
    };
  },

  /**
   * Enregistre une génération du membre dans « Mes parcours » (PRIVATE).
   * Une même génération n'est enregistrée qu'une fois.
   */
  async save(userId: string, generationId: string, input: RouteSaveInput): Promise<{ id: string }> {
    const [generation] = await db
      .select()
      .from(routeGenerations)
      .where(and(eq(routeGenerations.id, generationId), eq(routeGenerations.userId, userId)));
    if (!generation?.result || !generation.sportId) {
      throw new RouteError("Parcours généré introuvable", "GENERATION_NOT_FOUND", 404);
    }
    if (generation.savedRouteId) {
      const [existing] = await db.select({ id: routes.id }).from(routes).where(eq(routes.id, generation.savedRouteId));
      if (existing) return existing;
    }

    const { sport, kind } = await loadSport(generation.sportId);
    const result = generation.result;
    const [territory] = result.departmentCode
      ? await db
          .select({ id: territories.id })
          .from(territories)
          .where(eq(territories.inseeDepartmentCode, result.departmentCode))
      : [];

    return db.transaction(async (tx) => {
      const [route] = await tx
        .insert(routes)
        .values({
          name: input.name,
          description: input.description || null,
          geom: result.coordinates,
          startCity: result.startCity,
          startInseeCode: result.startInseeCode,
          departmentCode: result.departmentCode,
          territoryId: territory?.id ?? null,
          distanceM: result.distanceM,
          ascentM: result.ascentM,
          descentM: result.descentM,
          minAltitudeM: result.minAltitudeM,
          maxAltitudeM: result.maxAltitudeM,
          elevationProfile: result.elevationProfile,
          elevationSource: result.elevationSource,
          isLoop: result.isLoop,
          difficulty: estimateDifficulty(kind, result.distanceM, result.ascentM),
          terrain: result.terrain,
          instructions: result.instructions,
          source: "GENERATED",
          sourceLicense: GENERATED_LICENSE,
          sourceAttribution: GENERATED_ATTRIBUTION,
          visibility: "PRIVATE",
          creatorId: userId,
        })
        .returning({ id: routes.id });
      await tx.insert(routeSports).values({ routeId: route!.id, sportId: sport.id });
      await tx
        .update(routeGenerations)
        .set({ savedRouteId: route!.id })
        .where(eq(routeGenerations.id, generation.id));
      return route!;
    });
  },
};

/** Purge quotidienne des anciennes demandes de génération (jamais en test). */
export function startRouteGenerationPurge(): void {
  if (process.env.NODE_ENV === "test") return;
  const purge = () => {
    RouteGenerationService.purgeOld().catch((error) =>
      console.error("Erreur purge des générations de parcours:", error)
    );
  };
  setTimeout(purge, 60 * 1000).unref();
  setInterval(purge, 24 * 60 * 60 * 1000).unref();
}
