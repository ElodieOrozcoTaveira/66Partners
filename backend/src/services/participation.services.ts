import "dotenv/config";
import { and, desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { activities, conversations, participations, users } from "../db/schema.js";
import { BlockService, notBlockedWith } from "./block.services.js";
import { isUniqueViolation } from "../utils/db-errors.js";
import { ConversationService } from "./conversation.services.js";
import { tr } from "../utils/i18n.js";
import { NotificationService } from "./notification.services.js";
import { TerritoryService } from "./territory.services.js";
import { checkAudience } from "../utils/audience.js";

const db = drizzle(process.env.DATABASE_URL!);

/**
 * SERVICE PARTICIPATION
 *
 * Contient la logique métier liée aux demandes de participation
 * à une activité (rejoindre, accepter, refuser, annuler).
 */

export type Participation = typeof participations.$inferSelect;
export type ParticipationWithUser = Participation & {
  userPseudo: string;
  userAvatar: string | null;
};

// Erreurs métier personnalisées
export class ParticipationError extends Error {
  constructor(
    message: string,
    public code: string,
    public statusCode: number = 400
  ) {
    super(message);
    this.name = "ParticipationError";
  }
}

async function getParticipationOrThrow(
  participationId: string
): Promise<Participation> {
  const [participation] = await db
    .select()
    .from(participations)
    .where(eq(participations.id, participationId))
    .limit(1);

  if (!participation) {
    throw new ParticipationError(
      "Demande de participation non trouvée",
      "PARTICIPATION_NOT_FOUND",
      404
    );
  }

  return participation;
}

async function getActivityOrThrow(activityId: string) {
  const [activity] = await db
    .select()
    .from(activities)
    .where(eq(activities.id, activityId))
    .limit(1);

  if (!activity) {
    throw new ParticipationError(
      "Activité non trouvée",
      "ACTIVITY_NOT_FOUND",
      404
    );
  }

  return activity;
}

export class ParticipationService {
  /**
   * Demande pour rejoindre une activité
   */
  static async joinActivity(
    userId: string,
    activityId: string
  ): Promise<Participation> {
    const activity = await getActivityOrThrow(activityId);

    if (activity.creatorId === userId) {
      throw new ParticipationError(
        "Vous ne pouvez pas rejoindre votre propre activité",
        "CANNOT_JOIN_OWN_ACTIVITY",
        403
      );
    }

    // Blocage entre le membre et l'organisateur : l'activité lui est
    // invisible, la demande est refusée sans révéler le blocage.
    if (await BlockService.isBlockedBetween(userId, activity.creatorId)) {
      throw new ParticipationError("Activité non trouvée", "ACTIVITY_NOT_FOUND", 404);
    }

    // Activité réservée (entre femmes / entre hommes) : contrôle serveur,
    // genre lu en base — jamais une valeur envoyée par le client.
    const audienceCheck = await checkAudience(userId, activity.audience);
    if (!audienceCheck.ok) {
      throw new ParticipationError(audienceCheck.message, audienceCheck.code, 403);
    }

    const [existingParticipation] = await db
      .select({ id: participations.id })
      .from(participations)
      .where(
        and(
          eq(participations.userId, userId),
          eq(participations.activityId, activityId)
        )
      )
      .limit(1);

    if (existingParticipation) {
      throw new ParticipationError(
        "Vous avez déjà demandé à rejoindre cette activité",
        "ALREADY_REQUESTED",
        409
      );
    }

    let newParticipation: Participation | undefined;
    try {
      [newParticipation] = await db
        .insert(participations)
        .values({ userId, activityId })
        .returning();
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ParticipationError(
          "Vous avez déjà demandé à rejoindre cette activité",
          "ALREADY_REQUESTED",
          409
        );
      }
      throw error;
    }

    if (!newParticipation) {
      throw new ParticipationError(
        "Erreur lors de la création de la demande de participation",
        "PARTICIPATION_CREATION_FAILED",
        500
      );
    }

    const [requester] = await db
      .select({ pseudo: users.pseudo })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    // Le créateur peut avoir supprimé son compte (creatorId -> null) :
    // personne à notifier, l'activité reste fonctionnelle sans notification.
    if (activity.creatorId) {
      NotificationService.create({
        usersId: activity.creatorId,
        type: "PARTICIPATION_REQUESTED",
        contenu: (lang) =>
          tr(lang, '{{name}} veut rejoindre "{{title}}"', { name: requester?.pseudo ?? tr(lang, "Quelqu'un"), title: activity.title }),
        activityId: activity.id,
      }).catch((err) =>
        console.error("Erreur création notification (demande de participation):", err),
      );
    }

    return newParticipation;
  }

  /**
   * Acceptation d'une demande de participation (réservé au créateur de l'activité)
   */
  static async acceptParticipation(
    participationId: string,
    requesterId: string
  ): Promise<Participation> {
    const participation = await getParticipationOrThrow(participationId);
    const activity = await getActivityOrThrow(participation.activityId);

    if (activity.creatorId !== requesterId) {
      throw new ParticipationError(
        "Seul le créateur de l'activité peut accepter cette demande",
        "FORBIDDEN",
        403
      );
    }

    if (await BlockService.isBlockedBetween(requesterId, participation.userId)) {
      throw new ParticipationError(
        "Impossible d'accepter ce membre",
        "BLOCKED_MEMBER",
        403
      );
    }

    const acceptedParticipants = await db
      .select({ id: participations.id })
      .from(participations)
      .where(
        and(
          eq(participations.activityId, activity.id),
          eq(participations.status, "ACCEPTED")
        )
      );

    if (acceptedParticipants.length >= activity.maxParticipants) {
      throw new ParticipationError(
        "Le nombre maximum de participants est atteint",
        "ACTIVITY_FULL",
        409
      );
    }

    const [updatedParticipation] = await db
      .update(participations)
      .set({ status: "ACCEPTED" })
      .where(eq(participations.id, participationId))
      .returning();

    if (!updatedParticipation) {
      throw new ParticipationError(
        "Demande de participation non trouvée",
        "PARTICIPATION_NOT_FOUND",
        404
      );
    }

    // Ouvre la conversation de groupe dès la première acceptation
    const [existingConversation] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.activityId, activity.id))
      .limit(1);

    if (!existingConversation) {
      await db.insert(conversations).values({ activityId: activity.id });
    }

    NotificationService.create({
      usersId: updatedParticipation.userId,
      type: "PARTICIPATION_ACCEPTED",
      contenu: (lang) => tr(lang, 'Ta demande pour rejoindre "{{title}}" a été acceptée !', { title: activity.title }),
      activityId: activity.id,
    }).catch((err) =>
      console.error("Erreur création notification (participation acceptée):", err),
    );

    return updatedParticipation;
  }

  /**
   * Refus d'une demande de participation (réservé au créateur de l'activité)
   */
  static async refuseParticipation(
    participationId: string,
    requesterId: string
  ): Promise<Participation> {
    const participation = await getParticipationOrThrow(participationId);
    const activity = await getActivityOrThrow(participation.activityId);

    if (activity.creatorId !== requesterId) {
      throw new ParticipationError(
        "Seul le créateur de l'activité peut refuser cette demande",
        "FORBIDDEN",
        403
      );
    }

    // Un participant refusé (y compris déjà accepté puis re-refusé) ne doit
    // plus pouvoir activer/laisser actif le covoiturage pour cette activité.
    const [updatedParticipation] = await db
      .update(participations)
      .set({ status: "REFUSED", carpoolRequested: false })
      .where(eq(participations.id, participationId))
      .returning();

    if (!updatedParticipation) {
      throw new ParticipationError(
        "Demande de participation non trouvée",
        "PARTICIPATION_NOT_FOUND",
        404
      );
    }

    return updatedParticipation;
  }

  /**
   * Annulation d'une demande de participation (réservé à son auteur)
   */
  static async cancelParticipation(
    participationId: string,
    requesterId: string
  ): Promise<void> {
    const participation = await getParticipationOrThrow(participationId);

    if (participation.userId !== requesterId) {
      throw new ParticipationError(
        "Seul l'auteur de la demande peut l'annuler",
        "FORBIDDEN",
        403
      );
    }

    await db
      .delete(participations)
      .where(eq(participations.id, participationId));
  }

  /**
   * Statut de participation de l'utilisateur pour une activité (ou null).
   */
  static async getMine(
    activityId: string,
    userId: string
  ): Promise<Participation | null> {
    const [participation] = await db
      .select()
      .from(participations)
      .where(
        and(
          eq(participations.activityId, activityId),
          eq(participations.userId, userId)
        )
      )
      .limit(1);

    return participation ?? null;
  }

  /**
   * Liste des demandes de participation d'une activité.
   * - Le créateur voit toutes les demandes (en attente, acceptées, refusées),
   *   nécessaire pour la modération (accepter/refuser).
   * - Un participant accepté voit uniquement les participants déjà acceptés
   *   (avec qui il va pratiquer), jamais les demandes en attente/refusées
   *   d'autres personnes.
   * - Toute autre personne (non authentifiée ou non liée à l'activité) est
   *   bloquée ici, côté serveur — ne pas se reposer uniquement sur le
   *   masquage frontend.
   */
  static async listForActivity(
    activityId: string,
    requesterId: string
  ): Promise<ParticipationWithUser[]> {
    const activity = await getActivityOrThrow(activityId);
    const isCreator = activity.creatorId === requesterId;

    if (!isCreator) {
      const [ownParticipation] = await db
        .select()
        .from(participations)
        .where(
          and(
            eq(participations.activityId, activityId),
            eq(participations.userId, requesterId),
            eq(participations.status, "ACCEPTED")
          )
        )
        .limit(1);

      if (!ownParticipation) {
        throw new ParticipationError(
          "Seuls le créateur et les participants de l'activité peuvent voir cette liste",
          "FORBIDDEN",
          403
        );
      }
    }

    return db
      .select({
        id: participations.id,
        userId: participations.userId,
        activityId: participations.activityId,
        status: participations.status,
        carpoolRequested: participations.carpoolRequested,
        createdAt: participations.createdAt,
        userPseudo: users.pseudo,
        userAvatar: users.avatar,
      })
      .from(participations)
      .innerJoin(users, eq(users.id, participations.userId))
      .where(
        and(
          isCreator
            ? eq(participations.activityId, activityId)
            : and(
                eq(participations.activityId, activityId),
                eq(participations.status, "ACCEPTED")
              ),
          // Membres bloqués (dans un sens ou dans l'autre) : absents de la liste.
          notBlockedWith(requesterId, participations.userId)
        )
      )
      .orderBy(desc(participations.createdAt));
  }

  /**
   * Active "je souhaite covoiturer" pour un participant accepté, si le
   * créateur propose le covoiturage sur cette activité. Idempotent : une
   * réactivation réutilise la conversation existante et ne renvoie pas de
   * nouvelle notification au créateur (cf. section 9 — éviter les doublons).
   */
  static async requestCarpool(
    activityId: string,
    userId: string
  ): Promise<{ participation: Participation; conversationId: string }> {
    const activity = await getActivityOrThrow(activityId);

    if (!activity.carpoolEnabled) {
      throw new ParticipationError(
        "Le covoiturage n'est pas proposé pour cette activité",
        "CARPOOL_NOT_ENABLED",
        403
      );
    }

    const [participation] = await db
      .select()
      .from(participations)
      .where(
        and(
          eq(participations.activityId, activityId),
          eq(participations.userId, userId),
          eq(participations.status, "ACCEPTED")
        )
      )
      .limit(1);

    if (!participation) {
      throw new ParticipationError(
        "Seul un participant accepté peut activer le covoiturage",
        "NOT_ACCEPTED_PARTICIPANT",
        403
      );
    }

    // Résolution/création du fil privé AVANT la notification : si elle
    // échoue (covoiturage désactivé entre-temps, etc.), on ne notifie pas
    // pour rien. Le territoire passé est toujours celui de l'activité
    // elle-même (jamais une valeur fournie par le client) : cet appel est
    // déjà scopé à une activité précise, pas à un "territoire actif"
    // ambigu — cf. audit isolation territoriale de la messagerie.
    const activityTerritory = await TerritoryService.getById(activity.territoryId);
    const conversation = await ConversationService.getOrCreateCarpoolConversation(
      activityId,
      userId,
      userId,
      activityTerritory.code
    );

    if (!participation.carpoolRequested) {
      await db
        .update(participations)
        .set({ carpoolRequested: true })
        .where(eq(participations.id, participation.id));

      const [requester] = await db
        .select({ pseudo: users.pseudo })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      if (activity.creatorId) {
        NotificationService.create({
          usersId: activity.creatorId,
          type: "CARPOOL_REQUESTED",
          contenu: (lang) =>
            tr(lang, '{{name}} souhaite covoiturer pour "{{title}}"', { name: requester?.pseudo ?? tr(lang, "Un participant"), title: activity.title }),
          activityId: activity.id,
          carpoolParticipantId: userId,
        }).catch((err) =>
          console.error("Erreur création notification (covoiturage):", err),
        );
      }
    }

    return {
      participation: { ...participation, carpoolRequested: true },
      conversationId: conversation.id,
    };
  }

  /**
   * Désactive "je souhaite covoiturer". Ne touche jamais à la conversation
   * ni à son historique (cf. section 5) — se contente de retirer le statut.
   */
  static async cancelCarpoolRequest(activityId: string, userId: string): Promise<void> {
    await db
      .update(participations)
      .set({ carpoolRequested: false })
      .where(
        and(
          eq(participations.activityId, activityId),
          eq(participations.userId, userId)
        )
      );
  }
}
