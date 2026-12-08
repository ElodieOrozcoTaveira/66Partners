import {
  pgTable, uuid, varchar, text, timestamp, integer, smallint, boolean, pgEnum, unique, primaryKey, doublePrecision, index, uniqueIndex, bigint, date,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const sportLevelEnum = pgEnum("sport_level", ["BEGINNER", "INTERMEDIATE", "ADVANCED", "EXPERT"]);
export const participationStatusEnum = pgEnum("participation_status", ["PENDING", "ACCEPTED", "REFUSED"]);
export const activitiesStatusEnum = pgEnum("activities_status", ["PENDING", "CONFIRMED", "CANCELLED", "COMPLETED"]);
// Genre déclaré (facultatif, jamais public) : sert uniquement à contrôler
// l'accès aux activités réservées (cf. activities.audience). Pas de valeur
// "je préfère ne pas préciser" stockée : c'est l'absence de valeur (null).
export const genderEnum = pgEnum("gender", ["FEMALE", "MALE"]);
// Public d'une activité : ouverte à tous (par défaut), entre femmes, entre hommes.
export const activityAudienceEnum = pgEnum("activity_audience", ["ALL", "WOMEN", "MEN"]);
export const weekdayEnum = pgEnum("weekday", [
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
  "SUNDAY",
]);



export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  // Nullable : un compte créé via un fournisseur d'identité social (Google,
  // cf. social_accounts) n'a pas de mot de passe 66Partners tant qu'il n'en
  // définit pas un lui-même. AuthService.authenticateUser() traite un
  // password null comme des identifiants invalides, jamais comme un crash.
  password: varchar("password", { length: 255 }),
  pseudo: varchar("pseudo", { length: 100 }).notNull(),
  city: varchar("city", { length: 100 }),
  // Les 3 lignes de la carte "à propos" du profil (icônes fixes côté
  // frontend) — remplacent l'ancien champ bio (paragraphe libre), qui ne
  // mappait pas proprement sur ce format à 3 lignes structurées.
  headline: varchar("headline", { length: 200 }),
  lookingFor: varchar("looking_for", { length: 200 }),
  openTo: varchar("open_to", { length: 200 }),
  avatar: varchar("avatar", { length: 255 }),
  coverPhoto: varchar("cover_photo", { length: 255 }),
  resetPasswordTokenHash: varchar("reset_password_token_hash", { length: 64 }),
  resetPasswordExpiresAt: timestamp("reset_password_expires_at"),
  // Adresse email confirmée (lien reçu à l'inscription) ; null tant qu'elle
  // ne l'est pas. Comptes Google : confirmée d'office (email vérifié par Google).
  emailVerifiedAt: timestamp("email_verified_at"),
  emailVerificationTokenHash: varchar("email_verification_token_hash", { length: 64 }),
  emailVerificationExpiresAt: timestamp("email_verification_expires_at"),
  // Preuve d'acceptation explicite des CGU/Mentions légales/Politique de
  // confidentialité à l'inscription (cf. P1 audit RGPD). Nullable : les
  // comptes créés avant l'introduction de cette exigence n'ont pas cette
  // preuve et ne sont pas invités à l'accepter rétroactivement.
  termsAcceptedAt: timestamp("terms_accepted_at"),
  // Date de naissance (AAAA-MM-JJ), obligatoire à l'inscription : service
  // réservé aux 18 ans et plus. Null pour les comptes créés avant.
  birthDate: date("birth_date", { mode: "string" }),
  // Facultatif, renseigné par l'utilisateur lui-même (profil, ou au moment
  // de rejoindre une activité réservée). Jamais exposé aux autres membres :
  // seul GET /users/me (son propre profil) le renvoie.
  gender: genderEnum("gender"),
  // Être prévenu (in-app et push) des nouvelles activités de ses sports dans
  // son territoire. Activé par défaut, désactivable depuis son profil.
  notifyNewActivities: boolean("notify_new_activities").notNull().default(true),
  // Langue de l'interface, choisie à l'inscription (cf. utils/languages.ts).
  language: varchar("language", { length: 5 }).notNull().default("fr"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Créneaux de disponibilité récurrents affichés sur le profil ("Lundi
// 18h-20h", ...). startTime/endTime en "HH:mm" (comparaison lexicale valide
// pour un format zero-paddé) : pas besoin du type `time` de Postgres ici.
export const availabilities = pgTable("availabilities", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  weekday: weekdayEnum("weekday").notNull(),
  startTime: varchar("start_time", { length: 5 }).notNull(),
  endTime: varchar("end_time", { length: 5 }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => ({
  userIdx: index("availabilities_user_id_idx").on(t.userId),
}));

// Une déclinaison territoriale de la plateforme Partners (66Partners,
// 34Partners, ...). isActive sert uniquement à déterminer le(s) territoire(s)
// proposé(s) par défaut à un NOUVEL inscrit (cf. TerritoryService) — ça ne
// déclenche jamais de rattachement rétroactif des comptes existants.
export const territories = pgTable("territories", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: varchar("code", { length: 10 }).notNull().unique(),
  name: varchar("name", { length: 100 }).notNull(),
  slug: varchar("slug", { length: 100 }).notNull().unique(),
  brandName: varchar("brand_name", { length: 100 }).notNull(),
  // Code INSEE du département, utilisé pour l'API géographique (communes) —
  // générique par territoire, jamais une constante dans le code.
  inseeDepartmentCode: varchar("insee_department_code", { length: 3 }),
  tagline: varchar("tagline", { length: 200 }),
  // Dossier des assets du territoire sous frontend/public (ex. "/34partners") :
  // logo, hero, etc. trouvés par convention de noms. Null = assets par défaut.
  assetsPath: varchar("assets_path", { length: 100 }),
  logoUrl: varchar("logo_url", { length: 255 }),
  primaryColor: varchar("primary_color", { length: 20 }),
  secondaryColor: varchar("secondary_color", { length: 20 }),
  isActive: boolean("is_active").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Relation many-to-many : un compte utilisateur global peut être rattaché à
// plusieurs territoires (aujourd'hui uniquement le 66).
export const userTerritories = pgTable("user_territories", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  territoryId: uuid("territory_id").notNull().references(() => territories.id, { onDelete: "cascade" }),
  joinedAt: timestamp("joined_at").defaultNow().notNull(),
  isDefault: boolean("is_default").notNull().default(false),
}, (t) => ({
  pk: primaryKey({ columns: [t.userId, t.territoryId] }),
  // Garde-fou d'intégrité : au plus UN territoire par défaut par utilisateur.
  // TerritoryService.attachUserToActiveTerritories() ne pose déjà qu'un seul
  // isDefault=true (le premier territoire actif) — cet index partiel rend
  // cette invariante impossible à violer même par un futur bug ou un accès
  // direct à la base, sans jamais limiter le nombre de territoires par
  // utilisateur (multi-appartenance toujours possible).
  oneDefaultPerUser: uniqueIndex("user_territories_one_default_per_user")
    .on(t.userId)
    .where(sql`${t.isDefault} = true`),
}));

export const sports = pgTable("sports", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: varchar("name", { length: 100 }).notNull().unique(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const userSports = pgTable("user_sports", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  sportId: uuid("sport_id").notNull().references(() => sports.id, { onDelete: "cascade" }),
  level: sportLevelEnum("level").notNull(),
}, (t) => ({
  pk: primaryKey({ columns: [t.userId, t.sportId] }),
}));

// Sports mis en favori par un utilisateur (indépendant de userSports, qui
// sert au profil "sports pratiqués + niveau"). Sert au comptage "membres".
export const sportFavorites = pgTable("sport_favorites", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  sportId: uuid("sport_id").notNull().references(() => sports.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => ({
  pk: primaryKey({ columns: [t.userId, t.sportId] }),
}));

export const activities = pgTable("activities", {
  id: uuid("id").defaultRandom().primaryKey(),
  title: varchar("title", { length: 150 }).notNull(),
  description: text("description"),
  city: varchar("city", { length: 100 }).notNull(),
  startDate: timestamp("start_date").notNull(),
  latitude: doublePrecision("latitude"),
  longitude: doublePrecision("longitude"),
  levelRequired: sportLevelEnum("level_required").notNull(),
  maxParticipants: integer("max_participants").notNull(),
  status: activitiesStatusEnum("status").notNull().default("PENDING"),
  sportId: uuid("sport_id").notNull().references(() => sports.id),
  // Nullable : quand le créateur supprime son compte, l'activité reste
  // visible et fonctionnelle pour les autres participants (cf. chantier
  // suppression de compte) — le créateur est détaché (SET NULL), jamais
  // réassigné à un compte système artificiel, jamais l'activité elle-même
  // supprimée en cascade.
  creatorId: uuid("creator_id").references(() => users.id, { onDelete: "set null" }),
  // Territoire dans lequel l'activité se déroule (pas le territoire
  // d'origine du créateur). Backfillé pour les données existantes
  // (cf. seed-territories.ts) avant ce passage en NOT NULL.
  territoryId: uuid("territory_id").notNull().references(() => territories.id),
  // Choix du créateur, à la création ou en modification : permet aux
  // participants acceptés de se signaler comme intéressés par du
  // covoiturage (cf. participations.carpoolRequested). Désactiver ce champ
  // n'efface jamais l'historique des conversations déjà créées.
  carpoolEnabled: boolean("carpool_enabled").notNull().default(false),
  // Ouverte à tous, ou réservée (entre femmes / entre hommes) : contrôlé
  // côté serveur à la création, à la modification et à chaque demande de
  // participation (cf. utils/audience.ts).
  audience: activityAudienceEnum("audience").notNull().default("ALL"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => ({
  territoryIdx: index("activities_territory_id_idx").on(t.territoryId),
}));

export const participations = pgTable("participations", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  activityId: uuid("activity_id").notNull().references(() => activities.id, { onDelete: "cascade" }),
  status: participationStatusEnum("status").notNull().default("PENDING"),
  // "Je souhaite covoiturer" — uniquement significatif quand status=ACCEPTED
  // et activities.carpoolEnabled=true (revérifié côté serveur à chaque
  // action, jamais fait confiance tel quel). Remis à false par
  // ParticipationService lors d'une désinscription/refus.
  carpoolRequested: boolean("carpool_requested").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => ({
  uniqueUserActivity: unique().on(t.userId, t.activityId),
  // La contrainte unique ci-dessus (user_id, activity_id) ne couvre pas les
  // recherches par activity_id seul (ex. liste des participants d'une
  // activité) — colonne pourtant filtrée directement à de nombreux endroits
  // (participation.services.ts, conversation.services.ts, activity.services.ts).
  activityIdx: index("participations_activity_id_idx").on(t.activityId),
}));

export const conversations = pgTable("conversations", {
    id:uuid("id").defaultRandom().primaryKey(),
    activityId: uuid("activity_id").notNull().references(() => activities.id, { onDelete: "cascade" }),
    // NULL = conversation de groupe de l'activité (comportement historique,
    // inchangé — cf. index unique partiel ci-dessous). Non nul = fil privé
    // "covoiturage" entre le créateur et exactement ce participant.
    participantId: uuid("participant_id").references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => ({
  // Remplace l'ancien `.unique()` sur activityId seul : au plus UNE
  // conversation de groupe (participantId IS NULL) par activité...
  oneGroupPerActivity: uniqueIndex("conversations_activity_group_unique")
    .on(t.activityId)
    .where(sql`${t.participantId} IS NULL`),
  // ...et au plus UNE conversation covoiturage par couple activité+participant
  // (garantie anti-doublon au niveau base de données, pas seulement applicative).
  oneCarpoolPerParticipant: uniqueIndex("conversations_activity_participant_unique")
    .on(t.activityId, t.participantId)
    .where(sql`${t.participantId} IS NOT NULL`),
}))

export const messages = pgTable("messages", {
    id: uuid("id").defaultRandom().primaryKey(),
    contenu: text("contenu"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    usersId: uuid("users_id").notNull().references(()=>users.id, { onDelete: "cascade" }),
    conversationsId: uuid("conversations_id").notNull().references(()=>conversations.id, { onDelete: "cascade" }),
}, (t) => ({
  // conversationsId : filtré directement à chaque chargement de messages
  // (getMessages, listMine). usersId : jamais filtré directement aujourd'hui,
  // mais indexé pour la suppression en cascade d'un compte (ON DELETE CASCADE
  // sans index = balayage complet de la table à chaque suppression d'utilisateur).
  conversationsIdx: index("messages_conversations_id_idx").on(t.conversationsId),
  usersIdx: index("messages_users_id_idx").on(t.usersId),
}))

export const activityPhotos = pgTable("activity_photos", {
  id: uuid("id").defaultRandom().primaryKey(),
  activityId: uuid("activity_id").notNull().references(() => activities.id, { onDelete: "cascade" }),
  uploaderId: uuid("uploader_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  url: varchar("url", { length: 255 }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => ({
  // Filtré directement à chaque affichage des photos d'une activité
  // (listPhotos, ActivityService.getActivityById).
  activityIdx: index("activity_photos_activity_id_idx").on(t.activityId),
}));

export const notifications = pgTable("notifications", {
    id: uuid("id").defaultRandom().primaryKey(),
    type: varchar("type", { length: 100 }).notNull(),
    contenu: text("contenu"),
    estLu: boolean("est_lu").default(false),
    activityId: uuid("activity_id").references(() => activities.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    usersId: uuid("users_id").notNull().references(()=>users.id, { onDelete: "cascade" }),
}, (t) => ({
  // usersId : filtré directement à chaque liste/comptage de notifications
  // et à chaque marquage lu (notification.services.ts, 4 occurrences).
  usersIdx: index("notifications_users_id_idx").on(t.usersId),
}))

// Rappels d'activité déjà envoyés (cf. activityReminder.services.ts) : une
// ligne par activité, membre et type de rappel. La clé primaire garantit
// qu'un rappel n'est jamais envoyé deux fois, même si la vérification
// périodique tourne plusieurs fois ou sur plusieurs instances.
export const activityReminders = pgTable("activity_reminders", {
  activityId: uuid("activity_id").notNull().references(() => activities.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  // "DAY" (la veille) ou "HOUR" (1 h avant).
  kind: varchar("kind", { length: 10 }).notNull(),
  sentAt: timestamp("sent_at").defaultNow().notNull(),
}, (t) => ({
  pk: primaryKey({ columns: [t.activityId, t.userId, t.kind] }),
}));

// Un abonnement navigateur/PWA aux notifications push (Web Push standard,
// cf. push.services.ts). Un même utilisateur peut avoir plusieurs
// abonnements (plusieurs appareils/navigateurs) : l'endpoint identifie de
// façon unique un couple navigateur+appareil, donné par le navigateur lui-même.
export const pushSubscriptions = pgTable("push_subscriptions", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => ({
  userIdx: index("push_subscriptions_user_id_idx").on(t.userId),
}));

// Appareils de l'administrateur abonnés aux alertes admin (nouvelle
// inscription...). Table distincte de push_subscriptions : l'admin n'est pas
// un compte `users` (mot de passe partagé, cf. admin_credentials), et un même
// téléphone peut être à la fois abonné comme membre ET comme admin (même
// endpoint navigateur dans les deux tables, sans conflit).
export const adminPushSubscriptions = pgTable("admin_push_subscriptions", {
  id: uuid("id").defaultRandom().primaryKey(),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Fournisseurs d'identité externes rattachés à un compte 66Partners (Google
// pour l'instant, d'autres fournisseurs possibles plus tard) — table dédiée plutôt
// que de surcharger `users`, pour permettre plusieurs fournisseurs par
// utilisateur sans jamais faire du social la seule voie d'authentification).
// provider_user_id = claim "sub" du token du fournisseur (jamais l'email
// seul : Google recommande "sub" comme identifiant stable et unique).
export const socialAccounts = pgTable("social_accounts", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  provider: varchar("provider", { length: 32 }).notNull(),
  providerUserId: varchar("provider_user_id", { length: 255 }).notNull(),
  // Email tel que renvoyé par le fournisseur au moment de la liaison — pour
  // affichage/traçabilité uniquement, jamais utilisé comme identifiant de
  // connexion (c'est provider_user_id qui identifie le compte social).
  email: varchar("email", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => ({
  userIdx: index("social_accounts_user_id_idx").on(t.userId),
  providerAccountUnique: unique("social_accounts_provider_provider_user_id_unique").on(
    t.provider,
    t.providerUserId,
  ),
}));

export const opinion = pgTable("opinion", {
    id: uuid("id").defaultRandom().primaryKey(),
    notes: smallint("notes"),
    commentaire: text("commentaire"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    usersId: uuid("users_id").notNull().references(()=>users.id, { onDelete: "cascade" }),

})

// Table singleton (une seule ligne, id=1) : le mot de passe admin reste un
// secret partagé unique (pas de compte/email, cf. admin.services.ts), mais
// stocké ici plutôt que dans ADMIN_PASSWORD_HASH pour pouvoir être modifié à
// l'exécution via le flux "mot de passe oublié". Tant qu'aucune ligne
// n'existe, AdminAuthService retombe sur la variable d'env (compatibilité
// des déploiements existants).
export const adminCredentials = pgTable("admin_credentials", {
  id: integer("id").primaryKey().default(1),
  passwordHash: varchar("password_hash", { length: 255 }).notNull(),
  resetTokenHash: varchar("reset_token_hash", { length: 64 }),
  resetTokenExpiresAt: timestamp("reset_token_expires_at"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});


// --- Modération : signalements et blocages entre membres -------------------
// (exigence des stores pour une app avec échanges entre utilisateurs).

export const reportReasonEnum = pgEnum("report_reason", [
  "HARASSMENT",
  "INAPPROPRIATE",
  "SPAM",
  "DANGEROUS",
  "OTHER",
]);
// Ce qui est signalé : un profil, un message, une activité ou une photo.
export const reportContextEnum = pgEnum("report_context", ["PROFILE", "MESSAGE", "ACTIVITY", "PHOTO"]);
export const reportStatusEnum = pgEnum("report_status", ["OPEN", "RESOLVED"]);

export const userReports = pgTable("user_reports", {
  id: uuid("id").defaultRandom().primaryKey(),
  // SET NULL plutôt que CASCADE : un signalement reste consultable par
  // l'admin même si l'un des deux comptes est supprimé ensuite.
  reporterId: uuid("reporter_id").references(() => users.id, { onDelete: "set null" }),
  reportedUserId: uuid("reported_user_id").references(() => users.id, { onDelete: "set null" }),
  context: reportContextEnum("context").notNull(),
  // Identifiant du message / de l'activité / de la photo (pas de clé
  // étrangère : le contenu peut être supprimé, le signalement reste).
  targetId: uuid("target_id"),
  // Copie du contenu signalé au moment du signalement, pour que l'admin
  // puisse juger même si l'auteur le supprime ensuite.
  targetExcerpt: text("target_excerpt"),
  reason: reportReasonEnum("reason").notNull(),
  details: varchar("details", { length: 1000 }),
  status: reportStatusEnum("status").notNull().default("OPEN"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  resolvedAt: timestamp("resolved_at"),
}, (t) => ({
  statusIdx: index("user_reports_status_idx").on(t.status),
  reportedIdx: index("user_reports_reported_user_id_idx").on(t.reportedUserId),
}));

// Blocage : blockerId ne veut plus voir blockedId. Appliqué dans les deux
// sens (profils, activités, messages, photos), cf. block.services.ts.
export const userBlocks = pgTable("user_blocks", {
  blockerId: uuid("blocker_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  blockedId: uuid("blocked_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => ({
  pk: primaryKey({ columns: [t.blockerId, t.blockedId] }),
  blockedIdx: index("user_blocks_blocked_id_idx").on(t.blockedId),
}));

// Position approximative d'un membre, pour compter les sportifs autour de soi
// (onglet Explorer de l'app mobile). Arrondie à 2 décimales (~1 km) avant
// enregistrement, jamais renvoyée à qui que ce soit : seul un nombre de
// membres dans un rayon est exposé (cf. nearby.services.ts). Une ligne par
// membre, remplacée à chaque mise à jour ; supprimée avec le compte.
export const userLocations = pgTable("user_locations", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  latitude: doublePrecision("latitude").notNull(),
  longitude: doublePrecision("longitude").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => ({
  latitudeIdx: index("user_locations_latitude_idx").on(t.latitude),
}));

// Présence sur la carte « Sportifs autour de toi », sur consentement explicite :
// une ligne = visible, aucune ligne = invisible (défaut). Distincte de
// user_locations, dont la position n'est jamais montrée. Les coordonnées sont
// celles de la mairie de la commune choisie (donnée publique), jamais un GPS.
export const userMapProfiles = pgTable("user_map_profiles", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  inseeCode: varchar("insee_code", { length: 5 }).notNull(),
  sectorName: varchar("sector_name", { length: 100 }).notNull(),
  latitude: doublePrecision("latitude").notNull(),
  longitude: doublePrecision("longitude").notNull(),
  showAge: boolean("show_age").notNull().default(false),
  consentedAt: timestamp("consented_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => ({
  latitudeIdx: index("user_map_profiles_latitude_idx").on(t.latitude),
}));

// Compte Strava relié à un membre (OAuth 2.0). Les jetons sont chiffrés
// (AES-256-GCM, cf. utils/secretBox.ts) : jamais stockés en clair. Un seul
// compte Strava par membre, et un compte Strava ne peut être relié qu'à un
// seul membre. Supprimé avec le compte du membre.
export const stravaAccounts = pgTable("strava_accounts", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().unique().references(() => users.id, { onDelete: "cascade" }),
  stravaAthleteId: bigint("strava_athlete_id", { mode: "number" }).notNull().unique(),
  accessTokenEncrypted: text("access_token_encrypted").notNull(),
  refreshTokenEncrypted: text("refresh_token_encrypted").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  scope: varchar("scope", { length: 255 }).notNull(),
  // Nom affiché sur Strava, pour montrer au membre quel compte est relié.
  athleteName: varchar("athlete_name", { length: 120 }),
  athleteAvatarUrl: varchar("athlete_avatar_url", { length: 500 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// « Valider notre rencontre » : une activité 66Partners validée par un
// membre, avec l'activité Strava qui a été renommée (une seule fois).
export const stravaMeetingValidations = pgTable("strava_meeting_validations", {
  activityId: uuid("activity_id").notNull().references(() => activities.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  stravaActivityId: bigint("strava_activity_id", { mode: "number" }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => ({
  pk: primaryKey({ columns: [t.activityId, t.userId] }),
}));
