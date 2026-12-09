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
import { buildGpx, gpxFileName } from "../utils/gpx.js";

const db = drizzle(process.env.DATABASE_URL!);

/**
 * PARCOURS — lecture (découverte autour de soi, fiche).
 *
 * Visibilité : un parcours PUBLIC est visible de tout membre connecté ; un
 * parcours PRIVATE ou PENDING uniquement de son créateur, sauf s'il est
 * attaché à une activité (visible alors de ceux qui voient l'activité). Pour les autres il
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
  /** Déduit par nos règles (« convient aussi à… »), pas indiqué par la source. */
  derived: boolean;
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
  isFavorite: boolean;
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
    SELECT json_agg(json_build_object('id', s.id, 'name', s.name, 'derived', rs.derived) ORDER BY rs.derived, s.name)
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

/**
 * Parcours visible du membre : public, créé par lui, ou attaché à une activité
 * (les participants doivent voir le parcours de la sortie, même s'il est privé).
 */
const visibleTo = (userId: string) => sql`(
  r.visibility = 'PUBLIC' OR r.creator_id = ${userId}
  OR EXISTS (SELECT 1 FROM activities a WHERE a.route_id = r.id)
)`;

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

/** Mention de source dans les fichiers GPX (en anglais : lue par des applications tierces). */
export const GPX_ATTRIBUTION: Record<RouteSummary["source"], string> = {
  OSM: "Route data © OpenStreetMap contributors (ODbL). Not verified by 66Partners.",
  GENERATED:
    "Route calculated by openrouteservice.org by HeiGIT, data © OpenStreetMap contributors (ODbL). Not waymarked, not verified on the ground.",
  COMMUNITY: "Route shared by a 66Partners member, based on OpenStreetMap data (ODbL).",
};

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

  /** Favoris du membre (encore visibles), du plus récent au plus ancien. */
  async favorites(userId: string): Promise<RouteSummary[]> {
    const result = await db.execute<SummaryRow & { preview: string }>(sql`
      SELECT ${summaryColumns}
      FROM route_favorites f
      JOIN routes r ON r.id = f.route_id
      WHERE f.user_id = ${userId} AND ${visibleTo(userId)}
      ORDER BY f.created_at DESC
      LIMIT 200
    `);
    const levels = await userLevels(userId);
    return result.rows.map((row) => toSummary(row, levels, null));
  },

  async setFavorite(userId: string, routeId: string, favorite: boolean): Promise<void> {
    if (favorite) {
      const visible = await db.execute(sql`SELECT 1 FROM routes r WHERE r.id = ${routeId} AND ${visibleTo(userId)}`);
      if (!visible.rowCount) throw new RouteError("Parcours introuvable", "PARCOURS_NOT_FOUND", 404);
      await db.execute(sql`
        INSERT INTO route_favorites (user_id, route_id) VALUES (${userId}, ${routeId})
        ON CONFLICT DO NOTHING
      `);
    } else {
      await db.execute(sql`DELETE FROM route_favorites WHERE user_id = ${userId} AND route_id = ${routeId}`);
    }
  },

  /** Vérifie qu'un membre peut attacher ce parcours à une activité (il doit le voir). */
  async assertVisible(userId: string, routeId: string): Promise<void> {
    const visible = await db.execute(sql`SELECT 1 FROM routes r WHERE r.id = ${routeId} AND ${visibleTo(userId)}`);
    if (!visible.rowCount) throw new RouteError("Parcours introuvable", "PARCOURS_NOT_FOUND", 404);
  },

  /**
   * Proposer un de ses parcours générés aux autres membres : PRIVATE → PENDING,
   * en attente de validation par un admin (publication, pas vérification).
   */
  async propose(userId: string, routeId: string): Promise<void> {
    const result = await db.execute(sql`
      UPDATE routes SET visibility = 'PENDING', updated_at = now()
      WHERE id = ${routeId} AND creator_id = ${userId} AND visibility = 'PRIVATE' AND source = 'GENERATED'
    `);
    if (!result.rowCount) throw new RouteError("Ce parcours ne peut pas être proposé", "ROUTE_NOT_PROPOSABLE", 409);
  },

  /** Retirer sa proposition tant qu'elle n'est pas validée : PENDING → PRIVATE. */
  async withdraw(userId: string, routeId: string): Promise<void> {
    const result = await db.execute(sql`
      UPDATE routes SET visibility = 'PRIVATE', updated_at = now()
      WHERE id = ${routeId} AND creator_id = ${userId} AND visibility = 'PENDING'
    `);
    if (!result.rowCount) throw new RouteError("Aucune proposition en cours pour ce parcours", "ROUTE_NOT_PENDING", 409);
  },

  /** Admin : parcours proposés, du plus ancien au plus récent. */
  async pendingForAdmin(): Promise<
    (Omit<RouteSummary, "distanceFromSearchM" | "estimatedDurationMin"> & {
      coordinates: LngLat[];
      creator: { id: string; pseudo: string } | null;
      proposedAt: string;
    })[]
  > {
    const result = await db.execute<
      SummaryRow & { preview: string; geojson: string; creator_id: string | null; pseudo: string | null; updated_at: Date }
    >(sql`
      SELECT ${summaryColumns}, ST_AsGeoJSON(r.geom, 6) AS geojson, r.creator_id, u.pseudo, r.updated_at
      FROM routes r
      LEFT JOIN users u ON u.id = r.creator_id
      WHERE r.visibility = 'PENDING'
      ORDER BY r.updated_at
      LIMIT 100
    `);
    return result.rows.map((row) => {
      const { distanceFromSearchM: _distance, estimatedDurationMin: _duration, ...summary } = toSummary(row, new Map(), null);
      return {
        ...summary,
        coordinates: (JSON.parse(row.geojson) as { coordinates: LngLat[] }).coordinates,
        creator: row.creator_id && row.pseudo ? { id: row.creator_id, pseudo: row.pseudo } : null,
        proposedAt: new Date(row.updated_at).toISOString(),
      };
    });
  },

  /** Admin : publier (PUBLIC) ou refuser (retour en PRIVATE) une proposition. */
  async decide(routeId: string, decision: "APPROVE" | "REJECT"): Promise<void> {
    const visibility = decision === "APPROVE" ? "PUBLIC" : "PRIVATE";
    const result = await db.execute(sql`
      UPDATE routes SET visibility = ${visibility}::route_visibility, updated_at = now()
      WHERE id = ${routeId} AND visibility = 'PENDING'
    `);
    if (!result.rowCount) throw new RouteError("Aucune proposition en cours pour ce parcours", "ROUTE_NOT_PENDING", 409);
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

  /** Fichier GPX d'un parcours visible par le membre (mêmes règles que la fiche). */
  async gpx(userId: string, routeId: string): Promise<{ fileName: string; content: string }> {
    const route = await RouteService.getById(userId, routeId);
    const frontend = process.env.FRONTEND_URL;
    return {
      fileName: gpxFileName(route.name),
      content: buildGpx({
        name: route.name,
        description: route.description,
        coordinates: route.coordinates,
        attribution: GPX_ATTRIBUTION[route.source],
        link: frontend ? `${frontend.replace(/\/$/, "")}/parcours/${route.id}` : null,
      }),
    };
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
        is_visible: boolean;
        is_favorite: boolean;
      }
    >(sql`
      SELECT r.id, r.name, r.description, ${sportsJson} AS sports, r.start_city, r.start_longitude,
             r.start_latitude, r.distance_m, r.ascent_m, r.descent_m, r.is_loop, r.difficulty, r.terrain,
             r.source, r.min_altitude_m, r.max_altitude_m, r.elevation_profile, r.elevation_source,
             r.department_code, r.source_ref, r.source_license, r.source_attribution, r.source_updated_at,
             r.verified_at, r.created_at, r.creator_id, r.visibility, r.instructions,
             ST_AsGeoJSON(r.geom, 6) AS geojson,
             ${visibleTo(userId)} AS is_visible,
             EXISTS (SELECT 1 FROM route_favorites f WHERE f.route_id = r.id AND f.user_id = ${userId}) AS is_favorite
      FROM routes r
      WHERE r.id = ${routeId}
    `);
    const row = result.rows[0];
    const isOwner = !!row && row.creator_id === userId;
    if (!row || !row.is_visible) {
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
      isFavorite: row.is_favorite,
      estimatedDurationMin: minutes,
      durationLevel: level,
    };
  },
};
