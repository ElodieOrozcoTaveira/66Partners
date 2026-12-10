import "dotenv/config";
import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import {
  activities,
  participations,
  sports,
  stravaAccounts,
  stravaMeetingValidations,
  territories,
  users,
} from "../db/schema.js";
import { decryptSecret, encryptSecret } from "../utils/secretBox.js";
import { sendStravaLinkedEmail } from "./mail.services.js";
import { TerritoryService } from "./territory.services.js";
import { createStravaState, readStravaState } from "../utils/stravaState.js";
import { buildRecordingGpx, type RecordedPoint } from "../utils/gpx.js";
import type { StravaRecordingInput } from "../validations/strava.validations.js";
import { RouteError, RouteService } from "./route.services.js";

const db = drizzle(process.env.DATABASE_URL!);

const STRAVA_AUTHORIZE_URL = "https://www.strava.com/oauth/authorize";
const STRAVA_TOKEN_URL = "https://www.strava.com/oauth/token";
// Remplace oauth/deauthorize (retiré par Strava le 1er juin 2027).
const STRAVA_REVOKE_URL = "https://www.strava.com/oauth/revoke";
const STRAVA_API = "https://www.strava.com/api/v3";

/**
 * activity:read_all : lire aussi les activités privées (sinon une sortie
 * enregistrée en privé reste introuvable) ; activity:write : modifier le
 * titre et la description.
 */
export const STRAVA_SCOPE = "read,activity:read_all,activity:write";

/** Jeton considéré comme expiré s'il expire dans moins de 5 minutes. */
const REFRESH_MARGIN_MS = 5 * 60 * 1000;
/** Fenêtre de recherche de l'activité Strava autour de l'heure de la sortie. */
const SEARCH_BEFORE_MS = 3 * 60 * 60 * 1000;
const SEARCH_AFTER_MS = 12 * 60 * 60 * 1000;
/** Au-delà, la sortie est trop ancienne pour être validée. */
const MAX_VALIDATION_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** Sport 66Partners → sport_type Strava (envoi d'une sortie enregistrée). */
export const STRAVA_SPORT_TYPE: Record<string, string> = {
  Running: "Run",
  Trail: "TrailRun",
  Randonnée: "Hike",
  Marche: "Walk",
  Cyclisme: "Ride",
  VTT: "MountainBikeRide",
  Gravel: "GravelRide",
};

/** Sortie enregistrée : au plus 7 jours, au moins une minute, vitesse plausible. */
const MAX_RECORDING_AGE_S = 7 * 24 * 60 * 60;
const MIN_RECORDING_DURATION_S = 60;
const MAX_SPEED_MS = 45;
/** Strava traite un envoi en ~2 s en moyenne ; interrogé au plus une fois par seconde. */
const UPLOAD_POLL_ATTEMPTS = 8;

interface StravaUpload {
  id: number;
  status: string;
  error: string | null;
  activity_id: number | null;
}

function haversine([lon1, lat1]: RecordedPoint, [lon2, lat2]: RecordedPoint): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
  return 2 * 6_371_008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Trace incohérente (horloge, téléportation…) : refusée avant d'aller chez Strava. */
export function checkRecording(segments: RecordedPoint[][], nowS = Date.now() / 1000): string | null {
  const points = segments.flat();
  const first = points[0]![2];
  const last = points[points.length - 1]![2];
  if (first < nowS - MAX_RECORDING_AGE_S) return "Cette sortie est trop ancienne pour être envoyée.";
  if (last > nowS + 300) return "L'heure de la trace enregistrée est incohérente.";
  for (let i = 1; i < points.length; i++) {
    if (points[i]![2] < points[i - 1]![2]) return "L'heure de la trace enregistrée est incohérente.";
  }
  if (last - first < MIN_RECORDING_DURATION_S) return "La trace enregistrée est trop courte.";
  // Vitesse entre deux points d'un même segment (pas à travers une pause).
  for (const segment of segments) {
    for (let i = 1; i < segment.length; i++) {
      const elapsed = Math.max(segment[i]![2] - segment[i - 1]![2], 1);
      if (haversine(segment[i - 1]!, segment[i]!) > MAX_SPEED_MS * elapsed) {
        return "La trace enregistrée contient des sauts de position impossibles.";
      }
    }
  }
  return null;
}

export class StravaError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string,
    /** Statut HTTP renvoyé par Strava, quand l'erreur vient de Strava. */
    public readonly upstreamStatus?: number,
  ) {
    super(message);
    this.name = "StravaError";
  }
}

interface StravaTokenResponse {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  athlete?: { id: number; firstname?: string; lastname?: string; profile?: string; profile_medium?: string };
}

interface StravaActivitySummary {
  id: number;
  name: string;
  start_date: string;
}

interface StravaActivityDetail extends StravaActivitySummary {
  description: string | null;
}

function getConfig() {
  const clientId = process.env.STRAVA_CLIENT_ID;
  const clientSecret = process.env.STRAVA_CLIENT_SECRET;
  const redirectUri = process.env.STRAVA_REDIRECT_URI;
  if (!clientId || !clientSecret || !redirectUri || !process.env.STRAVA_TOKEN_ENCRYPTION_KEY) {
    throw new StravaError("STRAVA_NOT_CONFIGURED", 503, "La connexion à Strava n'est pas encore disponible.");
  }
  return { clientId, clientSecret, redirectUri };
}

async function stravaFetch<T>(url: string, init: RequestInit, failureCode: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch {
    throw new StravaError("STRAVA_UNAVAILABLE", 502, "Strava est injoignable pour le moment. Réessaie plus tard.");
  }
  if (response.status === 401) {
    throw new StravaError("STRAVA_UNAUTHORIZED", 409, "L'accès à ton compte Strava a expiré. Reconnecte Strava.", 401);
  }
  if (response.status === 429) {
    throw new StravaError("STRAVA_RATE_LIMITED", 429, "Trop de demandes vers Strava. Réessaie dans quelques minutes.");
  }
  if (!response.ok) {
    throw new StravaError(failureCode, 502, "Strava a refusé la demande. Réessaie plus tard.", response.status);
  }
  return (await response.json()) as T;
}

async function requestTokens(params: Record<string, string>): Promise<StravaTokenResponse> {
  const { clientId, clientSecret } = getConfig();
  const tokens = await stravaFetch<StravaTokenResponse>(
    STRAVA_TOKEN_URL,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, ...params }),
    },
    "STRAVA_TOKEN_FAILED",
  );
  if (!tokens.access_token || !tokens.refresh_token || !tokens.expires_at) {
    throw new StravaError("STRAVA_TOKEN_FAILED", 502, "Réponse inattendue de Strava.");
  }
  return tokens;
}

/**
 * Efface toutes les données Strava du membre (jetons, nom, photo, et les
 * numéros d'activités Strava des rencontres validées) : à la déconnexion, ou
 * quand le membre a retiré l'accès depuis Strava.
 */
async function forgetStravaData(userId: string): Promise<void> {
  await db.delete(stravaMeetingValidations).where(eq(stravaMeetingValidations.userId, userId));
  await db.delete(stravaAccounts).where(eq(stravaAccounts.userId, userId));
}

const ACCESS_REVOKED = () =>
  new StravaError(
    "STRAVA_NOT_LINKED",
    404,
    "L'accès à Strava a été retiré depuis Strava. Relie de nouveau ton compte pour continuer.",
  );

/** Strava refuse le jeton (400/401) : l'accès a été retiré côté Strava. */
function isRevoked(error: unknown): boolean {
  return error instanceof StravaError && (error.upstreamStatus === 400 || error.upstreamStatus === 401);
}

/** Mail de confirmation, sans jamais bloquer ni faire échouer la liaison. */
async function notifyLinked(userId: string, athleteName: string | null): Promise<void> {
  try {
    const [user] = await db
      .select({ email: users.email, pseudo: users.pseudo, language: users.language })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!user) return;
    const brand = await TerritoryService.getBrandForUser(userId);
    await sendStravaLinkedEmail(user, brand, athleteName);
  } catch (error) {
    console.error("Erreur envoi email de liaison Strava:", error);
  }
}

/** « Léa », « Léa et Tom », « Léa, Tom et Max », « Léa, Tom et 3 autres ». */
export function formatPartners(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length <= 3) return `${names.slice(0, -1).join(", ")} et ${names[names.length - 1]}`;
  return `${names.slice(0, 2).join(", ")} et ${names.length - 2} autres`;
}

export const StravaService = {
  /** URL vers laquelle rediriger le membre pour autoriser 66Partners sur Strava. */
  getAuthorizeUrl(userId: string): string {
    const { clientId, redirectUri } = getConfig();
    const url = new URL(STRAVA_AUTHORIZE_URL);
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("response_type", "code");
    // « force » : l'écran Strava montre toujours quel compte va être relié.
    url.searchParams.set("approval_prompt", "force");
    url.searchParams.set("scope", STRAVA_SCOPE);
    url.searchParams.set("state", createStravaState(userId));
    return url.toString();
  },

  /**
   * Retour de Strava : vérifie le state, échange le code contre les jetons,
   * puis enregistre (ou remplace) le compte Strava du membre.
   */
  async handleCallback(params: {
    code: string | undefined;
    state: string | undefined;
    scope: string | undefined;
    error: string | undefined;
  }) {
    if (params.error) {
      throw new StravaError("STRAVA_ACCESS_DENIED", 400, "Connexion à Strava annulée.");
    }
    const userId = params.state ? readStravaState(params.state) : null;
    if (!userId || !params.code) {
      throw new StravaError("STRAVA_INVALID_STATE", 400, "Lien de connexion Strava invalide ou expiré.");
    }
    const grantedScope = params.scope ?? "";
    if (!grantedScope.includes("activity:write") || !grantedScope.includes("activity:read")) {
      throw new StravaError(
        "STRAVA_SCOPE_MISSING",
        400,
        "Autorise l'accès en lecture et en écriture à tes activités pour relier Strava.",
      );
    }

    const tokens = await requestTokens({ code: params.code, grant_type: "authorization_code" });
    const athleteId = tokens.athlete?.id;
    if (!athleteId) throw new StravaError("STRAVA_TOKEN_FAILED", 502, "Réponse inattendue de Strava.");

    const [linkedElsewhere] = await db
      .select({ userId: stravaAccounts.userId })
      .from(stravaAccounts)
      .where(eq(stravaAccounts.stravaAthleteId, athleteId))
      .limit(1);
    if (linkedElsewhere && linkedElsewhere.userId !== userId) {
      throw new StravaError(
        "STRAVA_ALREADY_LINKED",
        409,
        "Ce compte Strava est déjà relié à un autre compte 66Partners.",
      );
    }

    const athleteName =
      [tokens.athlete?.firstname, tokens.athlete?.lastname].filter(Boolean).join(" ").slice(0, 120) || null;
    // Strava renvoie un chemin relatif (« avatar/athlete/large.png ») quand il n'y a pas de photo.
    const avatar = tokens.athlete?.profile_medium ?? tokens.athlete?.profile ?? "";
    const athleteAvatarUrl = avatar.startsWith("https://") ? avatar.slice(0, 500) : null;
    const values = {
      stravaAthleteId: athleteId,
      athleteName,
      athleteAvatarUrl,
      accessTokenEncrypted: encryptSecret(tokens.access_token),
      refreshTokenEncrypted: encryptSecret(tokens.refresh_token),
      expiresAt: new Date(tokens.expires_at * 1000),
      scope: grantedScope.slice(0, 255),
      updatedAt: new Date(),
    };
    const [previous] = await db
      .select({ stravaAthleteId: stravaAccounts.stravaAthleteId })
      .from(stravaAccounts)
      .where(eq(stravaAccounts.userId, userId))
      .limit(1);
    await db
      .insert(stravaAccounts)
      .values({ userId, ...values })
      .onConflictDoUpdate({ target: stravaAccounts.userId, set: values });

    const isNewLink = previous?.stravaAthleteId !== athleteId;
    if (isNewLink) void notifyLinked(userId, athleteName);

    return { userId, isNewLink };
  },

  /**
   * Jeton d'accès valide pour le membre : rafraîchi automatiquement auprès
   * de Strava s'il expire dans moins de 5 minutes.
   */
  async getValidStravaToken(userId: string): Promise<string> {
    const [account] = await db.select().from(stravaAccounts).where(eq(stravaAccounts.userId, userId)).limit(1);
    if (!account) {
      throw new StravaError("STRAVA_NOT_LINKED", 404, "Relie d'abord ton compte Strava.");
    }
    if (account.expiresAt.getTime() - Date.now() > REFRESH_MARGIN_MS) {
      return decryptSecret(account.accessTokenEncrypted);
    }

    let tokens: StravaTokenResponse;
    try {
      tokens = await requestTokens({
        grant_type: "refresh_token",
        refresh_token: decryptSecret(account.refreshTokenEncrypted),
      });
    } catch (error) {
      if (isRevoked(error)) {
        await forgetStravaData(userId);
        throw ACCESS_REVOKED();
      }
      throw error;
    }
    await db
      .update(stravaAccounts)
      .set({
        accessTokenEncrypted: encryptSecret(tokens.access_token),
        refreshTokenEncrypted: encryptSecret(tokens.refresh_token),
        expiresAt: new Date(tokens.expires_at * 1000),
        updatedAt: new Date(),
      })
      .where(eq(stravaAccounts.userId, userId));
    return tokens.access_token;
  },

  async getStatus(userId: string) {
    const [account] = await db
      .select({
        createdAt: stravaAccounts.createdAt,
        athleteName: stravaAccounts.athleteName,
        athleteAvatarUrl: stravaAccounts.athleteAvatarUrl,
      })
      .from(stravaAccounts)
      .where(eq(stravaAccounts.userId, userId))
      .limit(1);
    return {
      linked: Boolean(account),
      linkedAt: account?.createdAt ?? null,
      athleteName: account?.athleteName ?? null,
      athleteAvatarUrl: account?.athleteAvatarUrl ?? null,
    };
  },

  async getMeetingValidation(userId: string, activityId: string) {
    const [row] = await db
      .select({ stravaActivityId: stravaMeetingValidations.stravaActivityId })
      .from(stravaMeetingValidations)
      .where(and(eq(stravaMeetingValidations.activityId, activityId), eq(stravaMeetingValidations.userId, userId)))
      .limit(1);
    return row
      ? { validated: true, stravaUrl: `https://www.strava.com/activities/${row.stravaActivityId}` }
      : { validated: false, stravaUrl: null };
  },

  /** Révoque l'accès chez Strava (au mieux) puis oublie les jetons. */
  /**
   * Révoque l'accès 66Partners chez Strava (au mieux, jamais bloquant) :
   * à la déconnexion et à la suppression du compte 66Partners.
   */
  async revokeAtStrava(userId: string): Promise<void> {
    try {
      const { clientId, clientSecret } = getConfig();
      const [account] = await db
        .select({ refreshTokenEncrypted: stravaAccounts.refreshTokenEncrypted })
        .from(stravaAccounts)
        .where(eq(stravaAccounts.userId, userId))
        .limit(1);
      if (account) {
        // Révoquer le refresh token révoque aussi les access tokens associés.
        await fetch(STRAVA_REVOKE_URL, {
          method: "POST",
          headers: {
            Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({
            token: decryptSecret(account.refreshTokenEncrypted),
            token_type_hint: "refresh_token",
          }).toString(),
        });
      }
    } catch {
      // Jetons illisibles ou Strava injoignable : on supprime quand même.
    }
  },

  /** « Déconnecter Strava » : révoque l'accès puis efface les données Strava. */
  async disconnect(userId: string): Promise<void> {
    await StravaService.revokeAtStrava(userId);
    await forgetStravaData(userId);
  },

  /**
   * « Valider notre rencontre » : retrouve l'activité Strava du membre
   * correspondant à la sortie 66Partners et y ajoute ses partenaires et la
   * marque du territoire.
   */
  /**
   * Envoie à Strava la sortie enregistrée en suivant un parcours (trace GPS
   * horodatée du membre, jamais le tracé prévu). La trace n'est pas gardée
   * sur nos serveurs. Renvoie le lien de l'activité Strava dès qu'elle est
   * prête, sinon « en cours de traitement ».
   */
  async uploadRecording(
    userId: string,
    input: StravaRecordingInput,
  ): Promise<{ status: "ready" | "processing" | "duplicate"; activityUrl: string | null }> {
    try {
      await RouteService.assertVisible(userId, input.routeId);
    } catch (error) {
      if (error instanceof RouteError) throw new StravaError("PARCOURS_NOT_FOUND", 404, "Parcours introuvable");
      throw error;
    }
    const segments = input.segments as RecordedPoint[][];
    const problem = checkRecording(segments);
    if (problem) throw new StravaError("RECORDING_INVALID", 400, problem);

    const result = await db.execute<{ name: string; sport: string | null; brand: string | null }>(sql`
      SELECT r.name,
        (SELECT s.name FROM route_sports rs JOIN sports s ON s.id = rs.sport_id
          WHERE rs.route_id = r.id ORDER BY rs.derived, s.name LIMIT 1) AS sport,
        t.brand_name AS brand
      FROM routes r LEFT JOIN territories t ON t.id = r.territory_id
      WHERE r.id = ${input.routeId}
    `);
    const route = result.rows[0]!;
    const brand = route.brand ?? "66Partners";
    const link = `${process.env.FRONTEND_URL || "http://localhost:5173"}/parcours/${input.routeId}`;
    const firstTime = segments[0]![0]![2];

    const form = new FormData();
    form.set("file", new Blob([buildRecordingGpx({ name: route.name, segments })], { type: "application/gpx+xml" }), "sortie.gpx");
    form.set("data_type", "gpx");
    form.set("name", route.name.slice(0, 255));
    form.set("description", `${brand} · ${link}`);
    const sportType = route.sport ? STRAVA_SPORT_TYPE[route.sport] : undefined;
    if (sportType) form.set("sport_type", sportType);
    // Même sortie envoyée deux fois : même identifiant (Strava signale le doublon).
    form.set("external_id", `66partners-${createHash("sha256").update(`${userId}:${input.routeId}:${firstTime}`).digest("hex").slice(0, 24)}`);

    const token = await StravaService.getValidStravaToken(userId);
    const headers = { Authorization: `Bearer ${token}` };
    let upload = await stravaFetch<StravaUpload>(`${STRAVA_API}/uploads`, { method: "POST", headers, body: form }, "STRAVA_UPLOAD_FAILED");

    const pollMs = Number(process.env.STRAVA_UPLOAD_POLL_MS ?? 1200);
    for (let attempt = 0; attempt < UPLOAD_POLL_ATTEMPTS && !upload.activity_id && !upload.error; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, pollMs));
      upload = await stravaFetch<StravaUpload>(`${STRAVA_API}/uploads/${upload.id}`, { headers }, "STRAVA_UPLOAD_FAILED");
    }

    if (upload.error) {
      const duplicate = /duplicate of activity (\d+)/i.exec(upload.error);
      if (duplicate) return { status: "duplicate", activityUrl: `https://www.strava.com/activities/${duplicate[1]}` };
      throw new StravaError("STRAVA_UPLOAD_FAILED", 502, "Strava n'a pas pu traiter la sortie. Réessaie plus tard.");
    }
    return upload.activity_id
      ? { status: "ready", activityUrl: `https://www.strava.com/activities/${upload.activity_id}` }
      : { status: "processing", activityUrl: null };
  },

  async validateMeeting(userId: string, activityId: string) {
    const [activity] = await db
      .select({
        id: activities.id,
        startDate: activities.startDate,
        status: activities.status,
        creatorId: activities.creatorId,
        sportName: sports.name,
        brandName: territories.brandName,
      })
      .from(activities)
      .innerJoin(sports, eq(sports.id, activities.sportId))
      .innerJoin(territories, eq(territories.id, activities.territoryId))
      .where(eq(activities.id, activityId))
      .limit(1);
    if (!activity) throw new StravaError("ACTIVITY_NOT_FOUND", 404, "Activité introuvable.");
    if (activity.status === "CANCELLED") {
      throw new StravaError("ACTIVITY_CANCELLED", 409, "Cette activité a été annulée.");
    }

    const now = Date.now();
    const start = activity.startDate.getTime();
    if (start > now) {
      throw new StravaError("ACTIVITY_NOT_STARTED", 409, "Tu pourras valider la rencontre une fois la sortie commencée.");
    }
    if (now - start > MAX_VALIDATION_AGE_MS) {
      throw new StravaError("ACTIVITY_TOO_OLD", 409, "Cette sortie est trop ancienne pour être validée.");
    }

    const accepted = await db
      .select({ userId: participations.userId, pseudo: users.pseudo })
      .from(participations)
      .innerJoin(users, eq(users.id, participations.userId))
      .where(and(eq(participations.activityId, activityId), eq(participations.status, "ACCEPTED")));
    const members = [...accepted];
    if (activity.creatorId) {
      const [creator] = await db
        .select({ userId: users.id, pseudo: users.pseudo })
        .from(users)
        .where(eq(users.id, activity.creatorId))
        .limit(1);
      if (creator) members.unshift(creator);
    }
    if (!members.some((member) => member.userId === userId)) {
      throw new StravaError("NOT_A_MEMBER", 403, "Seuls les membres de la sortie peuvent valider la rencontre.");
    }
    const partners = members.filter((member) => member.userId !== userId).map((member) => member.pseudo);
    if (partners.length === 0) {
      throw new StravaError("NO_PARTNER", 409, "Personne ne t'a rejoint sur cette sortie : rien à valider.");
    }

    const [already] = await db
      .select({ stravaActivityId: stravaMeetingValidations.stravaActivityId })
      .from(stravaMeetingValidations)
      .where(and(eq(stravaMeetingValidations.activityId, activityId), eq(stravaMeetingValidations.userId, userId)))
      .limit(1);
    if (already) {
      throw new StravaError("ALREADY_VALIDATED", 409, "Tu as déjà validé cette rencontre.");
    }

    let match: StravaActivitySummary;
    let name: string;
    try {
      const token = await StravaService.getValidStravaToken(userId);
      const headers = { Authorization: `Bearer ${token}` };

      const searchUrl = new URL(`${STRAVA_API}/athlete/activities`);
      searchUrl.searchParams.set("after", String(Math.floor((start - SEARCH_BEFORE_MS) / 1000)));
      searchUrl.searchParams.set("before", String(Math.floor((start + SEARCH_AFTER_MS) / 1000)));
      searchUrl.searchParams.set("per_page", "30");
      const candidates = await stravaFetch<StravaActivitySummary[]>(
        searchUrl.toString(),
        { headers },
        "STRAVA_LIST_FAILED",
      );
      if (!Array.isArray(candidates) || candidates.length === 0) {
        throw new StravaError(
          "STRAVA_ACTIVITY_NOT_FOUND",
          404,
          "Aucune activité Strava trouvée autour de l'heure de la sortie. Synchronise ta montre puis réessaie.",
        );
      }
      match = candidates.reduce((best, candidate) =>
        Math.abs(new Date(candidate.start_date).getTime() - start) <
        Math.abs(new Date(best.start_date).getTime() - start)
          ? candidate
          : best,
      );

      const detail = await stravaFetch<StravaActivityDetail>(
        `${STRAVA_API}/activities/${match.id}`,
        { headers },
        "STRAVA_READ_FAILED",
      );
      const signature = `Rencontre réussie grâce à ${activity.brandName} ! 🤝`;
      const existing = (detail.description ?? "").trim();
      const description = existing.includes(signature) ? existing : [existing, signature].filter(Boolean).join("\n\n");
      name = `Sortie ${activity.sportName.toLowerCase()} avec ${formatPartners(partners)}`.slice(0, 255);

      await stravaFetch<StravaActivityDetail>(
        `${STRAVA_API}/activities/${match.id}`,
        {
          method: "PUT",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({ name, description }),
        },
        "STRAVA_UPDATE_FAILED",
      );

    } catch (error) {
      // Accès retiré depuis Strava pendant que le jeton était encore valide.
      if (error instanceof StravaError && error.upstreamStatus === 401) {
        await forgetStravaData(userId);
        throw ACCESS_REVOKED();
      }
      throw error;
    }

    await db.insert(stravaMeetingValidations).values({ activityId, userId, stravaActivityId: match.id });

    return {
      stravaActivityId: match.id,
      stravaUrl: `https://www.strava.com/activities/${match.id}`,
      name,
    };
  },
};
