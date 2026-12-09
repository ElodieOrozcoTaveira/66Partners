import "dotenv/config";
import { and, eq, gte, lte, ne, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import {
  activities,
  activitiesStatusEnum,
  activityPhotos,
  participations,
  sportLevelEnum,
  sports,
  territories,
  userMapProfiles,
  users,
  userSports,
  userTerritories,
} from "../db/schema.js";
import { notBlockedWith } from "./block.services.js";
import { localeOf, tr } from "../utils/i18n.js";
import type { Language } from "../utils/languages.js";
import { NotificationService } from "./notification.services.js";
import { PushService } from "./push.services.js";
import { TerritoryService } from "./territory.services.js";
import { checkAudience, requiredGender, type ActivityAudience } from "../utils/audience.js";
import { deleteUploadedFileIfUnreferenced } from "../utils/uploadedFiles.js";

import { RouteService } from "./route.services.js";

const db = drizzle(process.env.DATABASE_URL!);

/**
 * SERVICE ACTIVITÉ
 *
 * Contient la logique métier liée à la création, la consultation et
 * la gestion des activités sportives.
 */

export type ActivityLevel = (typeof sportLevelEnum.enumValues)[number];
export type ActivityStatus = (typeof activitiesStatusEnum.enumValues)[number];
export type Activity = typeof activities.$inferSelect;

export type ActivityWithDetails = Activity & {
  sportName: string;
  participantsCount: number;
  // Nullable : le créateur peut avoir supprimé son compte (creatorId passe
  // alors à null, cf. schema.ts) — l'activité reste visible et fonctionnelle
  // pour les autres participants, seule l'identité du créateur disparaît.
  creatorPseudo: string | null;
  creatorAvatar: string | null;
};

export interface ActivityCreateInput {
  title: string;
  description?: string | null;
  city: string;
  startDate: Date;
  latitude?: number | null;
  longitude?: number | null;
  levelRequired: ActivityLevel;
  maxParticipants: number;
  sportId: string;
  /** Territoire où se déroule l'activité. Si absent, résolu depuis le territoire
   *  par défaut du créateur — jamais fait confiance tel quel : l'appartenance
   *  du créateur au territoire est toujours vérifiée côté serveur. */
  territoryId?: string;
  carpoolEnabled?: boolean;
  /** Ouverte à tous (défaut) ou réservée — l'organisateur doit en faire partie. */
  audience?: ActivityAudience;
  /** Parcours de la sortie, visible du créateur (vérifié). */
  routeId?: string;
}

export interface ActivityUpdateInput {
  title?: string;
  description?: string | null;
  city?: string;
  startDate?: Date;
  latitude?: number | null;
  longitude?: number | null;
  levelRequired?: ActivityLevel;
  maxParticipants?: number;
  status?: ActivityStatus;
  sportId?: string;
  carpoolEnabled?: boolean;
  audience?: ActivityAudience;
  routeId?: string | null;
}

export interface ActivityFilters {
  city?: string;
  sportId?: string;
  status?: ActivityStatus;
  /** Ne retourne que les activités où cet utilisateur a une participation acceptée */
  participantId?: string;
  /** Ne retourne que les activités organisées par ce membre */
  creatorId?: string;
  /** Code du territoire (ex: "66") */
  territory?: string;
  /** Borne basse (incluse) sur activities.startDate — ex. "maintenant" pour
   *  n'exposer que les activités à venir dans les listes publiques. */
  from?: Date;
  /** Borne haute (incluse) sur activities.startDate. */
  to?: Date;
  /** Public de l'activité (ex. "WOMEN" pour les sorties entre femmes). */
  audience?: ActivityAudience;
  /** Membre connecté : les activités des membres bloqués (dans les deux sens) sont exclues. */
  viewerId?: string;
}

// Erreurs métier personnalisées
export class ActivityError extends Error {
  constructor(
    message: string,
    public code: string,
    public statusCode: number = 400
  ) {
    super(message);
    this.name = "ActivityError";
  }
}

/** Le créateur ne peut attacher qu'un parcours qu'il voit lui-même. */
async function assertRouteUsable(userId: string, routeId: string): Promise<void> {
  try {
    await RouteService.assertVisible(userId, routeId);
  } catch {
    throw new ActivityError("Parcours introuvable", "ROUTE_NOT_AVAILABLE", 400);
  }
}

async function assertSportExists(sportId: string): Promise<void> {
  const result = await db.execute(
    sql`SELECT 1 FROM sports WHERE id = ${sportId}::uuid LIMIT 1`
  );
  if (result.rows.length === 0) {
    throw new ActivityError("Sport non trouvé", "SPORT_NOT_FOUND", 404);
  }
}

// Alerte push sur le(s) téléphone(s) de l'admin à chaque nouvelle activité.
// Ne lève jamais : l'activité est déjà créée, l'alerte n'est qu'un plus.
async function notifyAdminsOfNewActivity(activity: Activity): Promise<void> {
  try {
    const [details] = await db
      .select({ pseudo: users.pseudo, sportName: sports.name, territoryName: territories.name })
      .from(activities)
      .innerJoin(sports, eq(sports.id, activities.sportId))
      .innerJoin(territories, eq(territories.id, activities.territoryId))
      .leftJoin(users, eq(users.id, activities.creatorId))
      .where(eq(activities.id, activity.id))
      .limit(1);
    if (!details) return;

    void PushService.sendToAdmins({
      title: "Nouvelle activité 🏃",
      body: `${details.pseudo ?? "Un membre"} propose « ${activity.title} » : ${details.sportName} à ${activity.city} (${details.territoryName}).`,
      url: `/admin/activites/${activity.id}`,
    });
  } catch (error) {
    console.error("Erreur alerte admin nouvelle activité:", error);
  }
}

/** Rayon autour de l'activité pour les membres dont on connaît la commune. */
const NEW_ACTIVITY_RADIUS_KM = 50;
const MAX_NEW_ACTIVITY_RECIPIENTS = 500;

const WHEN_OPTIONS: Intl.DateTimeFormatOptions = {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Paris",
};
const whenFormatters = new Map<Language, Intl.DateTimeFormat>();
function formatWhen(date: Date, language: Language): string {
  let formatter = whenFormatters.get(language);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(localeOf(language), WHEN_OPTIONS);
    whenFormatters.set(language, formatter);
  }
  return formatter.format(date);
}

/**
 * Prévient les membres concernés d'une nouvelle activité (in-app + push) :
 * même territoire, sport pratiqué, public compatible, ni l'organisateur ni
 * un membre bloqué, préférence activée, et à 50 km au plus quand leur
 * commune est connue (carte « Sportifs autour de toi »). Ne lève jamais.
 */
async function notifyMembersOfNewActivity(activity: Activity): Promise<void> {
  try {
    const [details] = await db
      .select({ pseudo: users.pseudo, sportName: sports.name })
      .from(activities)
      .innerJoin(sports, eq(sports.id, activities.sportId))
      .leftJoin(users, eq(users.id, activities.creatorId))
      .where(eq(activities.id, activity.id))
      .limit(1);
    if (!details) return;

    const gender = requiredGender(activity.audience);
    const { latitude: lat, longitude: lon } = activity;
    const withinRadius =
      lat !== null && lon !== null
        ? sql`not exists (
            select 1 from ${userMapProfiles} m
            where m.user_id = ${users.id}
              and 2 * 6371 * asin(sqrt(
                power(sin(radians(m.latitude - ${lat}) / 2), 2)
                + cos(radians(${lat})) * cos(radians(m.latitude))
                * power(sin(radians(m.longitude - ${lon}) / 2), 2)
              )) > ${NEW_ACTIVITY_RADIUS_KM}
          )`
        : undefined;

    const recipients = await db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          activity.creatorId ? ne(users.id, activity.creatorId) : undefined,
          eq(users.notifyNewActivities, true),
          sql`exists (select 1 from ${userTerritories} ut where ut.user_id = ${users.id} and ut.territory_id = ${activity.territoryId})`,
          sql`exists (select 1 from ${userSports} us where us.user_id = ${users.id} and us.sport_id = ${activity.sportId})`,
          activity.creatorId ? notBlockedWith(activity.creatorId, users.id) : undefined,
          gender ? eq(users.gender, gender) : undefined,
          withinRadius
        )
      )
      .limit(MAX_NEW_ACTIVITY_RECIPIENTS);
    if (recipients.length === 0) return;

    await NotificationService.createMany(
      recipients.map((recipient) => recipient.id),
      {
        type: "NEW_ACTIVITY",
        activityId: activity.id,
        contenu: (lang) =>
          tr(lang, "Nouvelle sortie {{sport}} : « {{title}} » à {{city}}, {{when}}. Proposée par {{name}}.", {
            sport: tr(lang, details.sportName),
            title: activity.title,
            city: activity.city,
            when: formatWhen(activity.startDate, lang),
            name: details.pseudo ?? tr(lang, "un membre"),
          }),
      }
    );
  } catch (error) {
    console.error("Erreur notification nouvelle activité:", error);
  }
}

export class ActivityService {
  /**
   * Création d'une nouvelle activité
   */
  static async createActivity(
    creatorId: string,
    data: ActivityCreateInput
  ): Promise<Activity> {
    await assertSportExists(data.sportId);
    if (data.routeId) await assertRouteUsable(creatorId, data.routeId);

    // Organiser une sortie demande une adresse email confirmée (limite les
    // faux comptes) ; rejoindre une sortie reste possible sans.
    const [creator] = await db
      .select({ emailVerifiedAt: users.emailVerifiedAt })
      .from(users)
      .where(eq(users.id, creatorId))
      .limit(1);
    if (creator && !creator.emailVerifiedAt) {
      throw new ActivityError(
        "Confirme ton adresse email pour organiser une sortie : clique sur le lien reçu à l'inscription.",
        "EMAIL_NOT_VERIFIED",
        403
      );
    }

    // Activité réservée : l'organisateur doit lui-même en faire partie
    // (une sortie "entre femmes" est organisée par une femme).
    if (data.audience && data.audience !== "ALL") {
      const check = await checkAudience(creatorId, data.audience);
      if (!check.ok) throw new ActivityError(check.message, check.code, 403);
    }

    // Un utilisateur a un territoire principal (isDefault), mais n'est
    // jamais restreint à y créer ses activités : il peut créer une activité
    // sur n'importe quel territoire réel (ex. de passage à Montpellier tout
    // en ayant 66Partners comme territoire principal) — l'appartenance
    // (user_territories) ne conditionne plus rien ici, seule l'existence du
    // territoire est vérifiée. Sans territoryId fourni par le client, on
    // retombe sur le territoire par défaut du créateur.
    let territoryId = data.territoryId;

    if (territoryId) {
      await TerritoryService.getById(territoryId);
    } else {
      const defaultTerritory = await TerritoryService.getDefaultTerritoryForUser(creatorId);
      if (!defaultTerritory) {
        throw new ActivityError(
          "Aucun territoire par défaut pour cet utilisateur",
          "NOT_TERRITORY_MEMBER",
          403
        );
      }
      territoryId = defaultTerritory.id;
    }

    const [newActivity] = await db
      .insert(activities)
      .values({
        ...data,
        creatorId,
        territoryId,
      })
      .returning();

    if (!newActivity) {
      throw new ActivityError(
        "Erreur lors de la création de l'activité",
        "ACTIVITY_CREATION_FAILED",
        500
      );
    }

    await notifyAdminsOfNewActivity(newActivity);
    await notifyMembersOfNewActivity(newActivity);

    return newActivity;
  }

  /**
   * Récupération d'une activité par son ID
   */
  static async getActivityById(activityId: string): Promise<ActivityWithDetails | null> {
    const [activity] = await db
      .select({
        id: activities.id,
        title: activities.title,
        description: activities.description,
        city: activities.city,
        startDate: activities.startDate,
        latitude: activities.latitude,
        longitude: activities.longitude,
        levelRequired: activities.levelRequired,
        maxParticipants: activities.maxParticipants,
        status: activities.status,
        sportId: activities.sportId,
        creatorId: activities.creatorId,
        territoryId: activities.territoryId,
        carpoolEnabled: activities.carpoolEnabled,
        audience: activities.audience,
        routeId: activities.routeId,
        createdAt: activities.createdAt,
        updatedAt: activities.updatedAt,
        sportName: sports.name,
        participantsCount: sql<number>`count(distinct case when ${participations.status} = 'ACCEPTED' then ${participations.id} end)`,
        creatorPseudo: users.pseudo,
        creatorAvatar: users.avatar,
      })
      .from(activities)
      .innerJoin(sports, eq(sports.id, activities.sportId))
      .leftJoin(users, eq(users.id, activities.creatorId))
      .leftJoin(participations, eq(participations.activityId, activities.id))
      .where(eq(activities.id, activityId))
      .groupBy(activities.id, sports.name, users.pseudo, users.avatar)
      .limit(1);

    if (!activity) return null;

    return { ...activity, participantsCount: Number(activity.participantsCount) };
  }

  /**
   * Récupération du détail d'une activité pour un utilisateur authentifié.
   * Aucune vérification d'appartenance au territoire : n'importe quel
   * utilisateur connecté peut consulter (et, via ParticipationService,
   * rejoindre) une activité sur n'importe quel territoire, pas seulement le
   * sien — cf. créer/rejoindre une activité de passage sur un autre
   * territoire que son territoire principal.
   */
  static async getActivityDetailForUser(activityId: string): Promise<ActivityWithDetails | null> {
    return ActivityService.getActivityById(activityId);
  }

  /**
   * Liste des activités, avec filtres optionnels. Inclut le nom du sport et
   * le nombre réel de participants acceptés (calculé à la volée).
   */
  static async listActivities(filters: ActivityFilters = {}): Promise<ActivityWithDetails[]> {
    const { city, sportId, status, participantId, creatorId, territory, from, to, audience, viewerId } = filters;

    const conditions = [
      city ? eq(activities.city, city) : undefined,
      sportId ? eq(activities.sportId, sportId) : undefined,
      status ? eq(activities.status, status) : undefined,
      creatorId ? eq(activities.creatorId, creatorId) : undefined,
      territory ? eq(territories.code, territory) : undefined,
      from ? gte(activities.startDate, from) : undefined,
      to ? lte(activities.startDate, to) : undefined,
      audience ? eq(activities.audience, audience) : undefined,
      viewerId ? notBlockedWith(viewerId, activities.creatorId) : undefined,
      participantId
        ? sql`exists (
            select 1 from ${participations} as participant_filter
            where participant_filter.activity_id = ${activities.id}
              and participant_filter.user_id = ${participantId}::uuid
              and participant_filter.status = 'ACCEPTED'
          )`
        : undefined,
    ].filter((condition) => condition !== undefined);

    const rows = await db
      .select({
        id: activities.id,
        title: activities.title,
        description: activities.description,
        city: activities.city,
        startDate: activities.startDate,
        latitude: activities.latitude,
        longitude: activities.longitude,
        levelRequired: activities.levelRequired,
        maxParticipants: activities.maxParticipants,
        status: activities.status,
        sportId: activities.sportId,
        creatorId: activities.creatorId,
        territoryId: activities.territoryId,
        carpoolEnabled: activities.carpoolEnabled,
        audience: activities.audience,
        routeId: activities.routeId,
        createdAt: activities.createdAt,
        updatedAt: activities.updatedAt,
        sportName: sports.name,
        participantsCount: sql<number>`count(distinct case when ${participations.status} = 'ACCEPTED' then ${participations.id} end)`,
        creatorPseudo: users.pseudo,
        creatorAvatar: users.avatar,
      })
      .from(activities)
      .innerJoin(sports, eq(sports.id, activities.sportId))
      .innerJoin(territories, eq(territories.id, activities.territoryId))
      .leftJoin(users, eq(users.id, activities.creatorId))
      .leftJoin(participations, eq(participations.activityId, activities.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .groupBy(activities.id, sports.name, users.pseudo, users.avatar)
      .orderBy(activities.startDate);

    return rows.map((row) => ({
      ...row,
      participantsCount: Number(row.participantsCount),
    }));
  }

  /**
   * Mise à jour d'une activité (réservé à son créateur)
   */
  static async updateActivity(
    activityId: string,
    requesterId: string,
    data: ActivityUpdateInput
  ): Promise<Activity> {
    const activity = await ActivityService.getActivityById(activityId);

    if (!activity) {
      throw new ActivityError("Activité non trouvée", "ACTIVITY_NOT_FOUND", 404);
    }

    if (activity.creatorId !== requesterId) {
      throw new ActivityError(
        "Seul le créateur peut modifier cette activité",
        "FORBIDDEN",
        403
      );
    }

    if (data.sportId) {
      await assertSportExists(data.sportId);
    }
    if (data.routeId) await assertRouteUsable(requesterId, data.routeId);

    if (data.audience && data.audience !== activity.audience) {
      // Revenir à "ouverte à tous" est toujours possible. Restreindre (ou
      // changer de public) exclurait des participants déjà acceptés : refusé
      // dès qu'il y en a un.
      if (data.audience !== "ALL") {
        if (activity.participantsCount > 0) {
          throw new ActivityError(
            "Le public ne peut plus être restreint : des participants ont déjà été acceptés.",
            "AUDIENCE_LOCKED",
            409
          );
        }
        const check = await checkAudience(requesterId, data.audience);
        if (!check.ok) throw new ActivityError(check.message, check.code, 403);
      }
    }

    const [updatedActivity] = await db
      .update(activities)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(activities.id, activityId))
      .returning();

    if (!updatedActivity) {
      throw new ActivityError("Activité non trouvée", "ACTIVITY_NOT_FOUND", 404);
    }

    return updatedActivity;
  }

  /**
   * Suppression d'une activité (réservé à son créateur)
   */
  static async deleteActivity(
    activityId: string,
    requesterId: string
  ): Promise<void> {
    const activity = await ActivityService.getActivityById(activityId);

    if (!activity) {
      throw new ActivityError("Activité non trouvée", "ACTIVITY_NOT_FOUND", 404);
    }

    if (activity.creatorId !== requesterId) {
      throw new ActivityError(
        "Seul le créateur peut supprimer cette activité",
        "FORBIDDEN",
        403
      );
    }

    // Photos qui vont disparaître en cascade avec l'activité : à capturer
    // AVANT la suppression, sans quoi les lignes ne seront plus
    // interrogeables — cf. chantier RGPD F-04.
    const photos = await db
      .select({ url: activityPhotos.url })
      .from(activityPhotos)
      .where(eq(activityPhotos.activityId, activityId));

    await db.delete(activities).where(eq(activities.id, activityId));

    await Promise.all(photos.map((photo) => deleteUploadedFileIfUnreferenced(photo.url)));
  }
}
