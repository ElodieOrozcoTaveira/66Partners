import "dotenv/config";
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { routes, routeSports, sports, territories, type LngLat, type RouteTerrain } from "../db/schema.js";
import {
  classifyTerrain,
  derivedSportNames,
  estimateDifficulty,
  haversineM,
  lineLengthM,
  SPORT_ACTIVITY_KIND,
  terrainPercentages,
  type TerrainCategory,
} from "../utils/routeMetrics.js";
import { CommuneService } from "./commune.services.js";
import { ElevationService } from "./elevation.services.js";

const db = drizzle(process.env.DATABASE_URL!);

/**
 * IMPORT DES ITINÉRAIRES BALISÉS OPENSTREETMAP
 *
 * Entrée : un fichier OPL (texte, une ligne par objet OSM) produit par
 * osmium à partir des extraits Geofabrik (cf. scripts/osm-routes-extract.sh) :
 * uniquement les relations route=hiking|foot|running|mtb|bicycle et les voies
 * et nœuds qu'elles utilisent.
 *
 * Pour chaque relation retenue : tracé continu reconstruit par PostGIS
 * (voies enchaînées dans l'ordre OSM, cf. chainWays), commune de départ (contours geo.api.gouv.fr), altimétrie (IGN),
 * difficulté estimée, répartition du terrain. Distance et dénivelé sont
 * toujours RECALCULÉS : les tags distance/ascent saisis à la main ne sont pas
 * repris.
 *
 * Relancé chaque mois : une relation dont la date OSM n'a pas changé n'est
 * pas recalculée (aucun appel IGN). Données sous licence ODbL : attribution
 * enregistrée avec chaque parcours.
 */

export const OCCITANIE_DEPARTMENTS = ["09", "11", "12", "30", "31", "32", "34", "46", "48", "65", "66", "81", "82"];

export const OSM_LICENSE = "ODbL-1.0";
export const OSM_ATTRIBUTION = "© contributeurs OpenStreetMap";

/** Type de relation OSM → sports 66Partners (noms en base) et longueurs admises. */
const ROUTE_TYPES: Record<string, { sports: string[]; minKm: number; maxKm: number }> = {
  hiking: { sports: ["Randonnée"], minKm: 1, maxKm: 40 },
  foot: { sports: ["Randonnée"], minKm: 1, maxKm: 40 },
  running: { sports: ["Running"], minKm: 1, maxKm: 50 },
  mtb: { sports: ["VTT"], minKm: 3, maxKm: 100 },
  bicycle: { sports: ["Cyclisme"], minKm: 5, maxKm: 200 },
};

/** Rôles de membres gardés : le tracé principal, dans le sens « aller ». */
const MAIN_ROLES = new Set(["", "main", "forward"]);
const INACTIVE_STATES = new Set(["proposed", "disused", "abandoned", "construction"]);
/** Relations traitées en parallèle. */
const IMPORT_CONCURRENCY = 4;
/** Départ et arrivée à moins de 200 m : boucle. */
const LOOP_TOLERANCE_M = 200;

export type SkipReason =
  | "not_a_route"
  | "unnamed"
  | "inactive"
  | "parent_relation"
  | "incomplete"
  | "not_continuous"
  | "length"
  | "outside_area";

export interface ImportStats {
  relations: number;
  created: number;
  updated: number;
  unchanged: number;
  withoutElevation: number;
  skipped: Partial<Record<SkipReason, number>>;
  pruned: number;
  /** Rattachements déduits (Trail, Running), toutes zones confondues. */
  derivedSports: number;
}

interface OsmWay {
  coordinates: LngLat[];
  terrain: TerrainCategory;
}

interface OsmRelation {
  id: number;
  timestamp: string;
  tags: Record<string, string>;
  members: { type: "n" | "w" | "r"; ref: number; role: string }[];
}

/** Décode l'échappement OPL (%xx% = caractère Unicode en hexadécimal). */
function unescapeOpl(value: string): string {
  return value.replace(/%([0-9a-fA-F]+)%/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)));
}

function parseFields(line: string): Map<string, string> {
  const fields = new Map<string, string>();
  for (const field of line.split(" ")) {
    if (field.length > 0) fields.set(field[0]!, field.slice(1));
  }
  return fields;
}

function parseTags(raw: string | undefined): Record<string, string> {
  const tags: Record<string, string> = {};
  if (!raw) return tags;
  for (const pair of raw.split(",")) {
    const separator = pair.indexOf("=");
    if (separator > 0) tags[unescapeOpl(pair.slice(0, separator))] = unescapeOpl(pair.slice(separator + 1));
  }
  return tags;
}

/** Lit le fichier OPL : nœuds, voies (avec leur terrain), relations. */
export async function readOpl(path: string) {
  const nodes = new Map<number, LngLat>();
  const ways = new Map<number, OsmWay>();
  const relations: OsmRelation[] = [];

  const lines = createInterface({ input: createReadStream(path, "utf8"), crlfDelay: Infinity });
  for await (const line of lines) {
    const kind = line[0];
    if (kind !== "n" && kind !== "w" && kind !== "r") continue;
    const id = Number(line.slice(1, line.indexOf(" ")));
    const fields = parseFields(line.slice(line.indexOf(" ") + 1));

    if (kind === "n") {
      const x = fields.get("x");
      const y = fields.get("y");
      if (x && y) nodes.set(id, [Number(x), Number(y)]);
    } else if (kind === "w") {
      const refs = (fields.get("N") ?? "").split(",").filter(Boolean);
      const coordinates: LngLat[] = [];
      for (const ref of refs) {
        const node = nodes.get(Number(ref.slice(1)));
        if (node) coordinates.push(node);
      }
      // Voie incomplète (hors de l'extrait) : ignorée, la relation le sera aussi.
      if (coordinates.length === refs.length && coordinates.length >= 2) {
        ways.set(id, { coordinates, terrain: classifyTerrain(parseTags(fields.get("T"))) });
      }
    } else {
      const members = (fields.get("M") ?? "")
        .split(",")
        .filter(Boolean)
        .map((member) => {
          const at = member.indexOf("@");
          return {
            type: member[0] as "n" | "w" | "r",
            ref: Number(member.slice(1, at)),
            role: unescapeOpl(member.slice(at + 1)),
          };
        });
      relations.push({ id, timestamp: fields.get("t") ?? "", tags: parseTags(fields.get("T")), members });
    }
  }
  return { ways, relations };
}

export interface RouteCandidate {
  sourceRef: string;
  sourceUpdatedAt: Date;
  name: string;
  description: string | null;
  sportNames: string[];
  wayLines: LngLat[][];
  terrainLengths: Record<TerrainCategory, number>;
  minKm: number;
  maxKm: number;
}

/** Relation OSM → candidat à l'import, ou raison du rejet. */
export function toCandidate(relation: OsmRelation, ways: Map<number, OsmWay>): RouteCandidate | SkipReason {
  const { tags } = relation;
  const routeType = ROUTE_TYPES[tags.route ?? ""];
  if (tags.type !== "route" || !routeType) return "not_a_route";
  // À défaut de nom, la référence balisée (ex. « PR12 »).
  const name = (tags["name:fr"] ?? tags.name ?? tags.ref ?? "").trim();
  if (!name) return "unnamed";
  if (INACTIVE_STATES.has(tags.state ?? "")) return "inactive";
  if (relation.members.some((member) => member.type === "r")) return "parent_relation";

  const wayLines: LngLat[][] = [];
  const terrainLengths: Record<TerrainCategory, number> = { paved: 0, unpaved: 0, path: 0, unknown: 0 };
  for (const member of relation.members) {
    if (member.type !== "w" || !MAIN_ROLES.has(member.role)) continue;
    const way = ways.get(member.ref);
    if (!way) return "incomplete";
    wayLines.push(way.coordinates);
    terrainLengths[way.terrain] += lineLengthM(way.coordinates);
  }
  if (wayLines.length === 0) return "incomplete";

  const description = (tags["description:fr"] ?? tags.description ?? "").trim();
  return {
    sourceRef: `relation/${relation.id}`,
    sourceUpdatedAt: new Date(relation.timestamp),
    name: name.slice(0, 200),
    description: description ? description.slice(0, 2000) : null,
    sportNames: routeType.sports,
    wayLines,
    terrainLengths,
    minKm: routeType.minKm,
    maxKm: routeType.maxKm,
  };
}

/** Écart maximal (m) comblé en ligne droite entre deux voies consécutives. */
export const MAX_JOIN_GAP_M = 25;

/**
 * Assemble les voies dans l'ordre des membres de la relation (ordre du
 * parcours dans OSM), en retournant chaque voie si besoin pour qu'elle parte
 * de la fin de la précédente. Null si deux voies consécutives sont séparées de
 * plus de MAX_JOIN_GAP_M (membres dans le désordre, tronçon manquant,
 * variantes) : le tracé ne serait pas un parcours continu.
 */
export function chainWays(wayLines: LngLat[][]): LngLat[] | null {
  const [first, ...rest] = wayLines;
  if (!first) return null;
  const line = [...first];
  for (const [index, way] of rest.entries()) {
    const wayStart = way[0]!;
    const wayEnd = way[way.length - 1]!;
    // Deuxième voie : la première a peut-être été saisie dans l'autre sens.
    if (index === 0) {
      const fromHead = Math.min(haversineM(line[0]!, wayStart), haversineM(line[0]!, wayEnd));
      const fromTail = Math.min(haversineM(line[line.length - 1]!, wayStart), haversineM(line[line.length - 1]!, wayEnd));
      if (fromHead < fromTail) line.reverse();
    }
    const tail = line[line.length - 1]!;
    const toStart = haversineM(tail, wayStart);
    const toEnd = haversineM(tail, wayEnd);
    if (Math.min(toStart, toEnd) > MAX_JOIN_GAP_M) return null;
    const oriented = toStart <= toEnd ? way : [...way].reverse();
    // Voies jointives : le nœud commun n'est pas répété.
    line.push(...(Math.min(toStart, toEnd) === 0 ? oriented.slice(1) : oriented));
  }
  return line;
}

export async function importOsmRoutes(options: {
  oplPath: string;
  departments?: string[];
  prune?: boolean;
  log?: (message: string) => void;
}): Promise<ImportStats> {
  const departments = new Set(options.departments ?? OCCITANIE_DEPARTMENTS);
  const log = options.log ?? (() => undefined);
  const stats: ImportStats = {
    relations: 0, created: 0, updated: 0, unchanged: 0, withoutElevation: 0, skipped: {}, pruned: 0, derivedSports: 0,
  };
  const skip = (reason: SkipReason) => {
    stats.skipped[reason] = (stats.skipped[reason] ?? 0) + 1;
  };

  const sportRows = await db.select({ id: sports.id, name: sports.name }).from(sports);
  const sportIds = new Map(sportRows.map((sport) => [sport.name, sport.id]));
  for (const { sports: names } of Object.values(ROUTE_TYPES)) {
    for (const name of names) if (!sportIds.has(name)) throw new Error(`Sport « ${name} » absent de la base`);
  }
  const territoryRows = await db
    .select({ id: territories.id, department: territories.inseeDepartmentCode })
    .from(territories);
  const territoryByDepartment = new Map(territoryRows.map((territory) => [territory.department, territory.id]));

  const existingRows = await db
    .select({ sourceRef: routes.sourceRef, sourceUpdatedAt: routes.sourceUpdatedAt, ascentM: routes.ascentM })
    .from(routes)
    .where(eq(routes.source, "OSM"));
  const existing = new Map(existingRows.map((row) => [row.sourceRef, row]));

  const communes = await CommuneService.loadIndex([...departments]);
  log(`${communes.size} communes chargées`);
  const { ways, relations } = await readOpl(options.oplPath);
  log(`${relations.length} relations lues, ${ways.size} voies`);
  const seen = new Set<string>();

  const processRelation = async (relation: OsmRelation): Promise<void> => {
    stats.relations += 1;
    const candidate = toCandidate(relation, ways);
    if (typeof candidate === "string") {
      skip(candidate);
      return;
    }

    const previous = existing.get(candidate.sourceRef);
    // Inchangée dans OSM et déjà complète : rien à recalculer.
    if (
      previous &&
      previous.ascentM !== null &&
      previous.sourceUpdatedAt?.getTime() === candidate.sourceUpdatedAt.getTime()
    ) {
      seen.add(candidate.sourceRef);
      stats.unchanged += 1;
      return;
    }

    const coordinates = chainWays(candidate.wayLines);
    if (!coordinates) {
      skip("not_continuous");
      return;
    }
    const distanceM = Math.round(lineLengthM(coordinates));
    if (distanceM < candidate.minKm * 1000 || distanceM > candidate.maxKm * 1000) {
      skip("length");
      return;
    }

    const [startLon, startLat] = coordinates[0]!;
    const commune = communes.locate(startLon, startLat);
    if (!commune || !departments.has(commune.departmentCode)) {
      skip("outside_area");
      return;
    }
    seen.add(candidate.sourceRef);

    let elevation = null;
    try {
      elevation = await ElevationService.profile(coordinates);
    } catch (error) {
      log(`Altimétrie indisponible pour ${candidate.sourceRef} : ${(error as Error).message}`);
    }
    if (!elevation) stats.withoutElevation += 1;

    const kind = SPORT_ACTIVITY_KIND[candidate.sportNames[0]!]!;
    const values = {
      name: candidate.name,
      description: candidate.description,
      geom: coordinates,
      startCity: commune.name,
      startInseeCode: commune.inseeCode,
      departmentCode: commune.departmentCode,
      territoryId: territoryByDepartment.get(commune.departmentCode) ?? null,
      distanceM,
      ascentM: elevation?.ascentM ?? null,
      descentM: elevation?.descentM ?? null,
      minAltitudeM: elevation?.minAltitudeM ?? null,
      maxAltitudeM: elevation?.maxAltitudeM ?? null,
      elevationProfile: elevation?.profile ?? null,
      elevationSource: elevation?.source ?? null,
      isLoop: haversineM(coordinates[0]!, coordinates[coordinates.length - 1]!) <= LOOP_TOLERANCE_M,
      difficulty: estimateDifficulty(kind, distanceM, elevation?.ascentM ?? null),
      terrain: terrainPercentages(candidate.terrainLengths) satisfies RouteTerrain,
      source: "OSM" as const,
      sourceRef: candidate.sourceRef,
      sourceLicense: OSM_LICENSE,
      sourceAttribution: OSM_ATTRIBUTION,
      sourceUpdatedAt: candidate.sourceUpdatedAt,
      visibility: "PUBLIC" as const,
      updatedAt: new Date(),
    };

    await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(routes)
        .values(values)
        .onConflictDoUpdate({ target: [routes.source, routes.sourceRef], set: values })
        .returning({ id: routes.id });
      await tx.delete(routeSports).where(eq(routeSports.routeId, row!.id));
      await tx
        .insert(routeSports)
        .values(candidate.sportNames.map((name) => ({ routeId: row!.id, sportId: sportIds.get(name)! })));
    });
    if (previous) stats.updated += 1;
    else stats.created += 1;
    if ((stats.created + stats.updated) % 50 === 0) log(`${stats.created + stats.updated} parcours enregistrés…`);
  };

  // Plusieurs relations à la fois : l'altimétrie (1 à 5 s par appel) est le
  // facteur limitant ; ElevationService espace déjà les appels (≤ 4/s).
  let nextIndex = 0;
  const worker = async () => {
    while (nextIndex < relations.length) await processRelation(relations[nextIndex++]!);
  };
  await Promise.all(Array.from({ length: IMPORT_CONCURRENCY }, worker));

  stats.derivedSports = await recomputeDerivedSports();

  if (options.prune) {
    const departmentList = [...departments];
    const stale = await db
      .select({ sourceRef: routes.sourceRef })
      .from(routes)
      .where(
        and(
          eq(routes.source, "OSM"),
          inArray(routes.departmentCode, departmentList),
          seen.size > 0 ? notInArray(routes.sourceRef, [...seen]) : undefined
        )
      );
    // Garde-fou : un extrait incomplet ne doit pas vider la base.
    if (stale.length > seen.size / 2) {
      log(`Nettoyage annulé : ${stale.length} parcours disparaîtraient pour ${seen.size} vus (extrait incomplet ?)`);
    } else if (stale.length > 0) {
      await db.delete(routes).where(
        and(eq(routes.source, "OSM"), inArray(routes.sourceRef, stale.map((row) => row.sourceRef!)))
      );
      stats.pruned = stale.length;
    }
  }

  return stats;
}

/**
 * Recalcule les sports déduits (Trail, Running) de tous les itinéraires OSM à
 * partir des valeurs enregistrées (aucun appel réseau) : fait à chaque import,
 * et seul via `routes:import -- --sports-only` quand les règles changent.
 * Renvoie le nombre de rattachements déduits.
 */
export async function recomputeDerivedSports(): Promise<number> {
  const sportRows = await db.select({ id: sports.id, name: sports.name }).from(sports);
  const sportIds = new Map(sportRows.map((sport) => [sport.name, sport.id]));
  const rows = await db.execute<{
    id: string;
    distance_m: number;
    ascent_m: number | null;
    terrain: RouteTerrain | null;
    sport_names: string[];
  }>(sql`
    SELECT r.id, r.distance_m, r.ascent_m, r.terrain,
           COALESCE(array_agg(s.name) FILTER (WHERE s.name IS NOT NULL), '{}') AS sport_names
    FROM routes r
    LEFT JOIN route_sports rs ON rs.route_id = r.id AND NOT rs.derived
    LEFT JOIN sports s ON s.id = rs.sport_id
    WHERE r.source = 'OSM'
    GROUP BY r.id
  `);
  const values: { routeId: string; sportId: string; derived: boolean }[] = [];
  for (const row of rows.rows) {
    for (const name of derivedSportNames(row.sport_names, {
      distanceM: row.distance_m,
      ascentM: row.ascent_m,
      terrain: row.terrain,
    })) {
      const sportId = sportIds.get(name);
      if (sportId) values.push({ routeId: row.id, sportId, derived: true });
    }
  }
  await db.transaction(async (tx) => {
    await tx.execute(sql`
      DELETE FROM route_sports rs USING routes r
      WHERE rs.route_id = r.id AND r.source = 'OSM' AND rs.derived
    `);
    for (let i = 0; i < values.length; i += 500) {
      await tx.insert(routeSports).values(values.slice(i, i + 500)).onConflictDoNothing();
    }
  });
  return values.length;
}
