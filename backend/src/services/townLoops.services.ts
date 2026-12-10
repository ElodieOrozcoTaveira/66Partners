import "dotenv/config";
import { inArray, like } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { routes, routeSports, sports, territories, type LngLat } from "../db/schema.js";
import { estimateDifficulty, haversineM, SPORT_ACTIVITY_KIND } from "../utils/routeMetrics.js";
import { CommuneService } from "./commune.services.js";
import { OrsError, OrsService, isOrsConfigured } from "./ors.services.js";
import {
  buildResult,
  GENERATED_ATTRIBUTION,
  GENERATED_LICENSE,
  SPORT_ORS_PROFILE,
} from "./routeGeneration.services.js";

const db = drizzle(process.env.DATABASE_URL!);

/**
 * BOUCLES PRÉ-GÉNÉRÉES AUTOUR DES COMMUNES.
 *
 * Pour qu'il y ait des parcours de course et de vélo partout (les itinéraires
 * balisés d'OSM sont surtout de la randonnée), on calcule avec
 * openrouteservice quelques boucles au départ du centre des communes assez
 * peuplées. Ce sont des CALCULS : source GENERATED, publiques, jamais
 * vérifiées (la fiche le dit), sans créateur.
 *
 * Budget : l'offre gratuite ORS est de 2 000 appels par jour, dont 1 500
 * réservés aux membres (ROUTE_GENERATIONS_GLOBAL_DAY). Un lancement fait au
 * plus `maxCalls` appels (400 par défaut) ; les boucles déjà calculées sont
 * sautées, on relance donc les jours suivants pour continuer.
 */

export interface TownLoopPlan {
  sport: string;
  distanceKm: number;
  minPopulation: number;
}

export const DEFAULT_TOWN_LOOP_PLANS: TownLoopPlan[] = [
  { sport: "Running", distanceKm: 5, minPopulation: 2_000 },
  { sport: "Running", distanceKm: 10, minPopulation: 2_000 },
  { sport: "Cyclisme", distanceKm: 40, minPopulation: 5_000 },
];

/** Écart admis entre la distance demandée et celle calculée. */
const DISTANCE_TOLERANCE = 0.25;
/** Au-delà, la boucle est surtout un aller-retour sur la même voie. */
const MAX_RETRACED_SHARE = 0.4;
/** Départ et arrivée à moins de 150 m : boucle. */
const LOOP_TOLERANCE_M = 150;
/** Pause entre deux appels ORS (limite de l'offre gratuite : 40 par minute). */
const CALL_SPACING_MS = 2_000;
/** Erreurs ORS de suite au-delà desquelles on arrête (service indisponible). */
const MAX_CONSECUTIVE_ERRORS = 5;

export type TownLoopSkip = "too_far_from_request" | "not_a_loop" | "out_and_back" | "no_route" | "outside_commune";

export interface TownLoopStats {
  communes: number;
  calls: number;
  created: number;
  alreadyDone: number;
  skipped: Partial<Record<TownLoopSkip, number>>;
  stoppedByBudget: boolean;
}

/** Référence stable d'une boucle (évite de la recalculer). */
export function townLoopRef(inseeCode: string, sport: string, distanceKm: number): string {
  const slug = sport.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  return `town-loop:${inseeCode}:${slug}:${distanceKm}`;
}

/**
 * Part de la longueur parcourue deux fois (aller-retour sur la même voie) :
 * segments comparés par leur milieu arrondi à ~10 m.
 */
export function retracedShare(coordinates: LngLat[]): number {
  const seen = new Map<string, number>();
  let total = 0;
  let retraced = 0;
  for (let i = 1; i < coordinates.length; i++) {
    const [x1, y1] = coordinates[i - 1]!;
    const [x2, y2] = coordinates[i]!;
    const length = haversineM(coordinates[i - 1]!, coordinates[i]!);
    total += length;
    const key = `${((x1 + x2) / 2).toFixed(4)},${((y1 + y2) / 2).toFixed(4)}`;
    if (seen.has(key)) retraced += length;
    else seen.set(key, length);
  }
  return total > 0 ? retraced / total : 0;
}

/** « 5 km », « 7,5 km ». */
function formatKmFr(distanceM: number): string {
  const km = distanceM / 1000;
  return km < 10 ? `${km.toFixed(1).replace(".", ",").replace(",0", "")} km` : `${Math.round(km)} km`;
}

export function townLoopName(distanceM: number, city: string): string {
  return `Boucle de ${formatKmFr(distanceM)} à ${city}`;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function generateTownLoops(options: {
  departments: string[];
  plans?: TownLoopPlan[];
  maxCalls?: number;
  /** Pause entre deux appels (tests : 0). */
  spacingMs?: number;
  log?: (message: string) => void;
}): Promise<TownLoopStats> {
  if (!isOrsConfigured()) throw new Error("ORS_API_KEY manquante");
  const plans = options.plans ?? DEFAULT_TOWN_LOOP_PLANS;
  const maxCalls = options.maxCalls ?? 400;
  const spacingMs = options.spacingMs ?? CALL_SPACING_MS;
  const log = options.log ?? (() => undefined);
  let consecutiveErrors = 0;
  const stats: TownLoopStats = { communes: 0, calls: 0, created: 0, alreadyDone: 0, skipped: {}, stoppedByBudget: false };
  const skip = (reason: TownLoopSkip) => {
    stats.skipped[reason] = (stats.skipped[reason] ?? 0) + 1;
  };

  const sportRows = await db
    .select({ id: sports.id, name: sports.name })
    .from(sports)
    .where(inArray(sports.name, [...new Set(plans.map((plan) => plan.sport))]));
  const sportIds = new Map(sportRows.map((sport) => [sport.name, sport.id]));
  for (const plan of plans) {
    if (!sportIds.has(plan.sport) || !SPORT_ORS_PROFILE[plan.sport]) throw new Error(`Sport « ${plan.sport} » non générable`);
  }
  const territoryRows = await db.select({ id: territories.id, department: territories.inseeDepartmentCode }).from(territories);
  const territoryByDepartment = new Map(territoryRows.map((territory) => [territory.department, territory.id]));
  const done = new Set(
    (await db.select({ ref: routes.sourceRef }).from(routes).where(like(routes.sourceRef, "town-loop:%"))).map((row) => row.ref)
  );

  for (const department of options.departments) {
    // Communes les plus peuplées d'abord : utiles en premier si le budget s'épuise.
    const communes = (await CommuneService.listWithCentre(department)).sort((a, b) => b.population - a.population);
    for (const commune of communes) {
      const todo = plans.filter((plan) => commune.population >= plan.minPopulation);
      if (todo.length === 0) continue;
      stats.communes += 1;
      for (const plan of todo) {
        const ref = townLoopRef(commune.inseeCode, plan.sport, plan.distanceKm);
        if (done.has(ref)) {
          stats.alreadyDone += 1;
          continue;
        }
        if (stats.calls >= maxCalls) {
          stats.stoppedByBudget = true;
          return stats;
        }
        // Deux essais au plus : ORS rend parfois une boucle bien plus courte ou
        // plus longue que demandé ; le second corrige la longueur demandée.
        const requestedM = plan.distanceKm * 1000;
        let askedM = requestedM;
        let ors = null;
        let failure: TownLoopSkip | "budget" | null = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          if (stats.calls >= maxCalls) {
            failure = "budget";
            break;
          }
          if (stats.calls > 0 && spacingMs > 0) await sleep(spacingMs);
          stats.calls += 1;
          try {
            ors = await OrsService.route({
              profile: SPORT_ORS_PROFILE[plan.sport]!,
              coordinates: [commune.centre],
              roundTrip: { lengthM: Math.round(askedM), seed: attempt },
            });
          } catch (error) {
            if (error instanceof OrsError && error.httpStatus === 429) {
              failure = "budget";
              break;
            }
            // Point sans boucle possible (ORS répond parfois 500, code 2099) :
            // on passe à la suite ; plusieurs échecs de suite = ORS en panne.
            if (!(error instanceof OrsError)) throw error;
            consecutiveErrors += 1;
            if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) throw error;
            failure = "no_route";
            break;
          }
          consecutiveErrors = 0;
          if (Math.abs(ors.distanceM - requestedM) <= requestedM * DISTANCE_TOLERANCE) {
            failure = null;
            break;
          }
          failure = "too_far_from_request";
          askedM = askedM * Math.min(1.6, Math.max(0.6, requestedM / Math.max(ors.distanceM, 1)));
        }
        if (failure === "budget") {
          // Plafond de ce lancement ou quota ORS du jour : on reprendra au prochain lancement.
          stats.stoppedByBudget = true;
          return stats;
        }
        if (failure || !ors) {
          skip(failure ?? "no_route");
          continue;
        }
        const coordinates = ors.coordinates;
        if (haversineM(coordinates[0]!, coordinates[coordinates.length - 1]!) > LOOP_TOLERANCE_M) {
          skip("not_a_loop");
          continue;
        }
        if (retracedShare(coordinates) > MAX_RETRACED_SHARE) {
          skip("out_and_back");
          continue;
        }

        const result = await buildResult(ors, "LOOP");
        // Départ recalé par ORS sur la voie la plus proche : il doit rester dans la commune.
        if (result.startInseeCode && result.startInseeCode !== commune.inseeCode) {
          skip("outside_commune");
          continue;
        }
        const kind = SPORT_ACTIVITY_KIND[plan.sport]!;
        await db.transaction(async (tx) => {
          const [route] = await tx
            .insert(routes)
            .values({
              name: townLoopName(result.distanceM, commune.name),
              description: null,
              geom: result.coordinates,
              startCity: commune.name,
              startInseeCode: commune.inseeCode,
              departmentCode: commune.departmentCode,
              territoryId: territoryByDepartment.get(commune.departmentCode) ?? null,
              distanceM: result.distanceM,
              ascentM: result.ascentM,
              descentM: result.descentM,
              minAltitudeM: result.minAltitudeM,
              maxAltitudeM: result.maxAltitudeM,
              elevationProfile: result.elevationProfile,
              elevationSource: result.elevationSource,
              isLoop: true,
              difficulty: estimateDifficulty(kind, result.distanceM, result.ascentM),
              terrain: result.terrain,
              instructions: result.instructions,
              source: "GENERATED",
              sourceRef: ref,
              sourceLicense: GENERATED_LICENSE,
              sourceAttribution: GENERATED_ATTRIBUTION,
              visibility: "PUBLIC",
              creatorId: null,
            })
            .returning({ id: routes.id });
          await tx.insert(routeSports).values({ routeId: route!.id, sportId: sportIds.get(plan.sport)! });
        });
        done.add(ref);
        stats.created += 1;
        if (stats.created % 20 === 0) log(`${stats.created} boucles enregistrées (${stats.calls} appels)…`);
      }
    }
  }
  return stats;
}

