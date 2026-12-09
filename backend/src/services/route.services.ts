import "dotenv/config";
import { eq, sql, type SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import {
  sports,
  userSports,
  type ElevationProfile,
  type LngLat,
  type RouteInstruction,
  type RouteTerrain,
} from "../db/schema.js";
import {
  estimateDurationMinutes,
  SPORT_ACTIVITY_KIND,
  type RouteDifficulty,
  type SportLevel,
} from "../utils/routeMetrics.js";
import type { RouteListQuery } from "../validations/route.validations.js";

const db = drizzle(process.env.DATABASE_URL!);

/**
 * PARCOURS — lecture (découverte autour de soi, fiche).
 *
 * Visibilité : un parcours PUBLIC est visible de tout membre connecté ; un
 * parcours PRIVATE ou PENDING uniquement de son créateur. Pour les autres il
 * « n'existe pas » (404, jamais 403 : on ne confirme pas son existence).
 */

export class RouteError extends Error {
  constructor(
    message: string,
    public code: string,
    public statusCode: number = 400
  ) {
    super(message);
    this.name = "RouteError";
  }
}

/** Tolérance de simplification du tracé d'aperçu (degrés, ≈ 50 m). */
const PREVIEW_TOLERANCE_DEG = 0.0005;

export interface RouteSport {
  id: string;
  name: string;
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
  source: "OSM" | "GENERATED" | "COMMUNITY";
  visibility: "PRIVATE" | "PENDING" | "PUBLIC";
  /** Distance à vol d'oiseau entre le point de recherche et le départ (null dans « Mes parcours »). */
  distanceFromSearchM: number | null;
  /** Durée indicative (min) selon le niveau du membre ; null si sport sans règle. */
  estimatedDurationMin: number | null;
  /** Tracé simplifié pour la carte. */
  preview: LngLat[];
}

export interface RouteDetail extends Omit<RouteSummary, "distanceFromSearchM" | "preview"> {
  description: string | null;
  end: LngLat;
  coordinates: LngLat[];
  minAltitudeM: number | null;
  maxAltitudeM: number | null;
  elevationProfile: ElevationProfile | null;
  elevationSource: string | null;
  departmentCode: string | null;
  sourceLicense: string | null;
  sourceAttribution: string | null;
  /** Lien vers l'objet dans la source (relation OSM), si elle est publique. */
  sourceUrl: string | null;
  sourceUpdatedAt: string | null;
  verifiedAt: string | null;
  /** Instructions de guidage (parcours générés), null sinon. */
  instructions: RouteInstruction[] | null;
  createdAt: string;
  isOwner: boolean;
  /** Niveau utilisé pour la durée indicative. */
  durationLevel: SportLevel;
}

/** Niveau déclaré du membre par sport (profil), pour la durée indicative. */
async function userLevels(userId: string): Promise<Map<string, SportLevel>> {
  const rows = await db
    .select({ sportId: userSports.sportId, level: userSports.level })
    .from(userSports)
    .where(eq(userSports.userId, userId));
  return new Map(rows.map((row) => [row.sportId, row.level]));
}

/**
 * Sport de référence d'un parcours pour la durée : celui filtré s'il en fait
 * partie, sinon le premier ; niveau du membre dans ce sport (intermédiaire à
 * défaut).
 */
function duration(
  routeSports: RouteSport[],
  levels: Map<string, SportLevel>,
  metrics: { distanceM: number; ascentM: number | null; descentM: number | null },
  preferredSportId?: string
): { minutes: number | null; level: SportLevel } {
  const sport = routeSports.find((item) => item.id === preferredSportId) ?? routeSports[0];
  const level = (sport && levels.get(sport.id)) || "INTERMEDIATE";
  const kind = sport ? SPORT_ACTIVITY_KIND[sport.name] : undefined;
  if (!kind) return { minutes: null, level };
  return {
    minutes: estimateDurationMinutes(kind, metrics.distanceM, metrics.ascentM, metrics.descentM, level),
    level,
  };
}

const sportsJson = sql`
  COALESCE((
    SELECT json_agg(json_build_object('id', s.id, 'name', s.name) ORDER BY s.name)
    FROM route_sports rs JOIN ${sports} s ON s.id = rs.sport_id
    WHERE rs.route_id = r.id
  ), '[]'::json)`;

interface SummaryRow {
  id: string;
  name: string;
  sports: RouteSport[];
  start_city: string | null;
  start_longitude: number;
  start_latitude: number;
  distance_m: number;
  ascent_m: number | null;
  descent_m: number | null;
  is_loop: boolean;
  difficulty: RouteDifficulty | null;
  terrain: RouteTerrain | null;
  source: RouteSummary["source"];
  visibility: RouteSummary["visibility"];
  [key: string]: unknown;
}

const summaryColumns = sql`
  r.id, r.name, ${sportsJson} AS sports, r.start_city, r.start_longitude, r.start_latitude,
  r.distance_m, r.ascent_m, r.descent_m, r.is_loop, r.difficulty, r.terrain, r.source, r.visibility,
  ST_AsGeoJSON(ST_Simplify(r.geom, ${PREVIEW_TOLERANCE_DEG}), 5) AS preview`;

function toSummary(
  row: SummaryRow & { preview: string },
  levels: Map<string, SportLevel>,
  distanceFromSearchM: number | null,
  preferredSportId?: string
): RouteSummary {
  const metrics = { distanceM: row.distance_m, ascentM: row.ascent_m, descentM: row.descent_m };
  return {
    id: row.id,
    name: row.name,
    sports: row.sports,
    startCity: row.start_city,
    start: [row.start_longitude, row.start_latitude],
    ...metrics,
    isLoop: row.is_loop,
    difficulty: row.difficulty,
    terrain: row.terrain,
    source: row.source,
    visibility: row.visibility,
    distanceFromSearchM,
    estimatedDurationMin: duration(row.sports, levels, metrics, preferredSportId).minutes,
    preview: (JSON.parse(row.preview) as { coordinates: LngLat[] }).coordinates,
  };
}

export const RouteService = {
  async list(userId: string, query: RouteListQuery): Promise<RouteSummary[]> {
    const origin = sql`ST_SetSRID(ST_MakePoint(${query.lng}, ${query.lat}), 4326)::geography`;
    const filters: SQL[] = [
      sql`r.visibility = 'PUBLIC'`,
      sql`ST_DWithin(r.start_point, ${origin}, ${query.radiusKm * 1000})`,
    ];
    if (query.sportId) {
      filters.push(sql`EXISTS (SELECT 1 FROM route_sports rs WHERE rs.route_id = r.id AND rs.sport_id = ${query.sportId})`);
    }
    if (query.minKm !== undefined) filters.push(sql`r.distance_m >= ${Math.round(query.minKm * 1000)}`);
    if (query.maxKm !== undefined) filters.push(sql`r.distance_m <= ${Math.round(query.maxKm * 1000)}`);
    // Dénivelé inconnu : exclu dès qu'un maximum est demandé (pas de supposition).
    if (query.maxAscent !== undefined) filters.push(sql`r.ascent_m <= ${query.maxAscent}`);
    if (query.difficulty) filters.push(sql`r.difficulty = ${query.difficulty}`);
    if (query.loop !== undefined) filters.push(sql`r.is_loop = ${query.loop}`);
    if (query.terrain) filters.push(sql`(r.terrain ->> ${query.terrain})::int >= 50`);

    const result = await db.execute<SummaryRow & { distance_from_m: number; preview: string }>(sql`
      SELECT ${summaryColumns}, ST_Distance(r.start_point, ${origin}) AS distance_from_m
      FROM routes r
      WHERE ${sql.join(filters, sql` AND `)}
      ORDER BY distance_from_m
      LIMIT ${query.limit}
    `);

    const levels = await userLevels(userId);
    return result.rows.map((row) => toSummary(row, levels, Math.round(row.distance_from_m), query.sportId));
  },

  /** « Mes parcours » : parcours créés par le membre (générés, puis proposés), du plus récent au plus ancien. */
  async mine(userId: string): Promise<RouteSummary[]> {
    const result = await db.execute<SummaryRow & { preview: string }>(sql`
      SELECT ${summaryColumns}
      FROM routes r
      WHERE r.creator_id = ${userId}
      ORDER BY r.created_at DESC
      LIMIT 200
    `);
    const levels = await userLevels(userId);
    return result.rows.map((row) => toSummary(row, levels, null));
  },

  /**
   * Supprime un parcours du membre. Un parcours public (déjà partagé) ou
   * importé ne se supprime pas ici.
   */
  async remove(userId: string, routeId: string): Promise<void> {
    const result = await db.execute(sql`
      DELETE FROM routes
      WHERE id = ${routeId} AND creator_id = ${userId} AND visibility <> 'PUBLIC' AND source <> 'OSM'
    `);
    if (!result.rowCount) throw new RouteError("Parcours introuvable", "PARCOURS_NOT_FOUND", 404);
  },

  async getById(userId: string, routeId: string): Promise<RouteDetail> {
    const result = await db.execute<
      SummaryRow & {
        description: string | null;
        geojson: string;
        min_altitude_m: number | null;
        max_altitude_m: number | null;
        elevation_profile: ElevationProfile | null;
        elevation_source: string | null;
        department_code: string | null;
        source_ref: string | null;
        source_license: string | null;
        source_attribution: string | null;
        source_updated_at: Date | null;
        verified_at: Date | null;
        created_at: Date;
        creator_id: string | null;
        instructions: RouteInstruction[] | null;
      }
    >(sql`
      SELECT r.id, r.name, r.description, ${sportsJson} AS sports, r.start_city, r.start_longitude,
             r.start_latitude, r.distance_m, r.ascent_m, r.descent_m, r.is_loop, r.difficulty, r.terrain,
             r.source, r.min_altitude_m, r.max_altitude_m, r.elevation_profile, r.elevation_source,
             r.department_code, r.source_ref, r.source_license, r.source_attribution, r.source_updated_at,
             r.verified_at, r.created_at, r.creator_id, r.visibility, r.instructions,
             ST_AsGeoJSON(r.geom, 6) AS geojson
      FROM routes r
      WHERE r.id = ${routeId}
    `);
    const row = result.rows[0];
    const isOwner = !!row && row.creator_id === userId;
    if (!row || (row.visibility !== "PUBLIC" && !isOwner)) {
      throw new RouteError("Parcours introuvable", "PARCOURS_NOT_FOUND", 404);
    }

    const coordinates = (JSON.parse(row.geojson) as { coordinates: LngLat[] }).coordinates;
    const metrics = { distanceM: row.distance_m, ascentM: row.ascent_m, descentM: row.descent_m };
    const { minutes, level } = duration(row.sports, await userLevels(userId), metrics);
    const toIso = (value: Date | string | null) => (value ? new Date(value).toISOString() : null);

    return {
      id: row.id,
      name: row.name,
      description: row.description,
      sports: row.sports,
      startCity: row.start_city,
      start: [row.start_longitude, row.start_latitude],
      end: coordinates[coordinates.length - 1]!,
      coordinates,
      ...metrics,
      minAltitudeM: row.min_altitude_m,
      maxAltitudeM: row.max_altitude_m,
      elevationProfile: row.elevation_profile,
      elevationSource: row.elevation_source,
      isLoop: row.is_loop,
      difficulty: row.difficulty,
      terrain: row.terrain,
      departmentCode: row.department_code,
      source: row.source,
      visibility: row.visibility,
      sourceLicense: row.source_license,
      sourceAttribution: row.source_attribution,
      sourceUrl:
        row.source === "OSM" && row.source_ref ? `https://www.openstreetmap.org/${row.source_ref}` : null,
      sourceUpdatedAt: toIso(row.source_updated_at),
      verifiedAt: toIso(row.verified_at),
      instructions: row.instructions,
      createdAt: toIso(row.created_at)!,
      isOwner,
      estimatedDurationMin: minutes,
      durationLevel: level,
    };
  },
};
