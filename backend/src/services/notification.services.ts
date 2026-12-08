import "dotenv/config";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { notifications, users } from "../db/schema.js";
import { PushService } from "./push.services.js";
import { TerritoryService } from "./territory.services.js";
import { LANGUAGES, type Language } from "../utils/languages.js";

const db = drizzle(process.env.DATABASE_URL!);

// Lien profond ouvert par la notification push, par type (cf. App.tsx).
function pushUrlFor(input: CreateNotificationInput): string | undefined {
  if (!input.activityId) return undefined;
  // carpoolParticipantId présent : pointe directement vers le fil privé
  // covoiturage concerné (identifié par ce participant), pas la messagerie
  // de groupe de l'activité.
  if (input.type === "NEW_MESSAGE" || input.type === "CARPOOL_REQUESTED") {
    return input.carpoolParticipantId
      ? `/messages/${input.activityId}?carpool=${input.carpoolParticipantId}`
      : input.type === "NEW_MESSAGE"
        ? `/messages/${input.activityId}`
        : `/activities/${input.activityId}`;
  }
  if (
    input.type === "PARTICIPATION_ACCEPTED" ||
    input.type === "PARTICIPATION_REQUESTED" ||
    input.type === "ACTIVITY_REMINDER" ||
    input.type === "NEW_ACTIVITY"
  ) {
    return `/activities/${input.activityId}`;
  }
  return undefined;
}

/**
 * SERVICE NOTIFICATIONS
 *
 * Gère la création et la consultation des notifications d'un utilisateur
 * (participation acceptée, nouveau message, etc.).
 */

export type Notification = typeof notifications.$inferSelect;

// Types de notifications émis par l'application (colonne `type` = varchar libre en base)
export type NotificationType =
  | "PARTICIPATION_ACCEPTED"
  | "PARTICIPATION_REQUESTED"
  | "NEW_MESSAGE"
  | "CARPOOL_REQUESTED"
  | "ACTIVITY_REMINDER"
  | "NEW_ACTIVITY";

/** Texte fixe, ou rédigé dans la langue de chaque destinataire. */
export type NotificationText = string | ((language: Language) => string);

export interface CreateNotificationInput {
  usersId: string;
  type: NotificationType;
  contenu: NotificationText;
  activityId?: string;
  /** Identité (publique) du participant du fil covoiturage concerné — sert
   *  uniquement à construire le lien profond de la notification push. */
  carpoolParticipantId?: string;
}

// Une notification est considérée non lue si `estLu` est false ou absent (legacy).
const unreadCondition = or(isNull(notifications.estLu), eq(notifications.estLu, false));

// L'envoi push est un canal en plus de la notification in-app, jamais un
// prérequis : un utilisateur non abonné (ou un échec d'envoi) ne doit jamais
// faire échouer l'action qui a déclenché la notification.
function sendPush(input: CreateNotificationInput & { contenu: string }): void {
  const url = pushUrlFor(input);
  TerritoryService.getBrandForUser(input.usersId)
    .then((brand) =>
      PushService.sendToUser(input.usersId, {
        title: brand.brandName,
        body: input.contenu,
        ...(url ? { url } : {}),
      })
    )
    .catch((error) => console.error("Erreur envoi notification push:", error));
}

export class NotificationService {
  static async create(input: CreateNotificationInput): Promise<void> {
    await NotificationService.createMany([input.usersId], input);
  }

  /** Même notification pour plusieurs membres : une seule écriture en base. */
  static async createMany(usersIds: string[], input: Omit<CreateNotificationInput, "usersId">): Promise<void> {
    if (usersIds.length === 0) return;
    const render = input.contenu;
    let rows: { usersId: string; contenu: string }[];
    if (typeof render === "function") {
      // Texte rédigé dans chaque langue, la base retient celui de la langue
      // du membre : une seule requête, comme une insertion simple (pas de
      // lecture préalable de la langue).
      const texts = new Map(LANGUAGES.map((language) => [language, render(language)]));
      const contenu = sql`CASE ${users.language} ${sql.join(
        LANGUAGES.filter((language) => language !== "fr").map(
          (language) => sql`WHEN ${language} THEN ${texts.get(language)}`,
        ),
        sql` `,
      )} ELSE ${texts.get("fr")} END`;
      const result = await db.execute<{ users_id: string; contenu: string }>(sql`
        INSERT INTO ${notifications} (users_id, type, contenu, activity_id, est_lu)
        SELECT ${users.id}, ${input.type}::varchar, (${contenu})::text, ${input.activityId ?? null}::uuid, false
        FROM ${users}
        WHERE ${inArray(users.id, usersIds)}
        RETURNING users_id, contenu
      `);
      rows = result.rows.map((row) => ({ usersId: row.users_id, contenu: row.contenu }));
    } else {
      rows = usersIds.map((usersId) => ({ usersId, contenu: render }));
      await db.insert(notifications).values(
        rows.map(({ usersId, contenu }) => ({
          usersId,
          type: input.type,
          contenu,
          activityId: input.activityId ?? null,
          estLu: false,
        }))
      );
    }
    for (const row of rows) sendPush({ ...input, ...row });
  }

  static async listMine(userId: string, limit = 30): Promise<Notification[]> {
    return db
      .select()
      .from(notifications)
      .where(eq(notifications.usersId, userId))
      .orderBy(desc(notifications.createdAt))
      .limit(limit);
  }

  static async getUnreadCount(userId: string): Promise<number> {
    const rows = await db
      .select({ id: notifications.id })
      .from(notifications)
      .where(and(eq(notifications.usersId, userId), unreadCondition));

    return rows.length;
  }

  static async markAsRead(notificationId: string, userId: string): Promise<void> {
    await db
      .update(notifications)
      .set({ estLu: true })
      .where(and(eq(notifications.id, notificationId), eq(notifications.usersId, userId)));
  }

  static async markAllAsRead(userId: string): Promise<void> {
    await db
      .update(notifications)
      .set({ estLu: true })
      .where(and(eq(notifications.usersId, userId), unreadCondition));
  }
}
