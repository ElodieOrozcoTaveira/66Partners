import { inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { users } from "../db/schema.js";
import { LANGUAGES, type Language } from "./languages.js";

const db = drizzle(process.env.DATABASE_URL!);

/**
 * Textes envoyés aux membres (notifications, e-mails) dans leur langue.
 *
 * Comme sur le site, la phrase française sert de clé : `tr("fr", clé)`
 * renvoie la phrase telle quelle, `tr("es", clé)` sa traduction si elle
 * existe (sinon le français, jamais vide). Variables : `{{nom}}`.
 */
const ES: Record<string, string> = {
  // Participation
  '{{name}} veut rejoindre "{{title}}"': "{{name}} quiere unirse a «{{title}}»",
  'Ta demande pour rejoindre "{{title}}" a été acceptée !': "¡Tu solicitud para unirte a «{{title}}» ha sido aceptada!",
  '{{name}} souhaite covoiturer pour "{{title}}"': "{{name}} quiere compartir coche para «{{title}}»",
  "Quelqu'un": "Alguien",
  "Un participant": "Un participante",
  "un membre": "un miembro",
  // Messages
  '{{name}} a envoyé un message dans "{{title}}"': "{{name}} ha enviado un mensaje en «{{title}}»",
  '{{name}} a envoyé un message (covoiturage) pour "{{title}}"': "{{name}} ha enviado un mensaje (coche compartido) para «{{title}}»",
  // Nouvelle activité
  "Nouvelle sortie {{sport}} : « {{title}} » à {{city}}, {{when}}. Proposée par {{name}}.":
    "Nueva salida de {{sport}}: «{{title}}» en {{city}}, {{when}}. Propuesta por {{name}}.",
  // Rappels
  "« {{title}} » commence bientôt, à {{time}}{{place}}.": "«{{title}}» empieza pronto, a las {{time}}{{place}}.",
  "Rappel : « {{title}} » {{when}}{{place}}.": "Recordatorio: «{{title}}» {{when}}{{place}}.",
  "aujourd'hui à {{time}}": "hoy a las {{time}}",
  "demain à {{time}}": "mañana a las {{time}}",
  "le {{day}} à {{time}}": "el {{day}} a las {{time}}",
  // E-mails : objets
  "Bienvenue sur {{brand}} 🎉": "Bienvenido/a a {{brand}} 🎉",
  "Bienvenue sur {{brand}} : confirme ton adresse email": "Bienvenido/a a {{brand}}: confirma tu correo electrónico",
  "Réinitialise ton mot de passe {{brand}}": "Restablece tu contraseña de {{brand}}",
  "Votre compte {{brand}} a été supprimé": "Tu cuenta de {{brand}} ha sido eliminada",
  "Ton compte Strava est relié à {{brand}}": "Tu cuenta de Strava está vinculada a {{brand}}",
  // E-mails : contenu
  "Une question ? Écris-nous à": "¿Alguna pregunta? Escríbenos a",
  "Bienvenue {{name}} 👋": "Bienvenido/a, {{name}} 👋",
  "Merci de rejoindre la communauté <strong>{{brand}}</strong>. Tu peux dès maintenant créer ou rejoindre des activités sportives près de chez toi{{territory}}.":
    "Gracias por unirte a la comunidad <strong>{{brand}}</strong>. Ya puedes crear actividades deportivas cerca de ti{{territory}} o unirte a ellas.",
  "Prêt à trouver ton prochain partenaire de sport ?": "¿Listo/a para encontrar a tu próximo compañero de deporte?",
  "Découvrir les activités": "Descubrir las actividades",
  "Merci de rejoindre la communauté <strong>{{brand}}</strong>. Il ne reste qu'une étape : confirme ton adresse email pour pouvoir organiser tes premières sorties.":
    "Gracias por unirte a la comunidad <strong>{{brand}}</strong>. Solo queda un paso: confirma tu correo electrónico para poder organizar tus primeras salidas.",
  "Le lien est valable 48 heures.": "El enlace es válido durante 48 horas.",
  "Confirmer mon adresse": "Confirmar mi correo",
  "Réinitialise ton mot de passe": "Restablece tu contraseña",
  "Bonjour {{name}}, tu as demandé à réinitialiser le mot de passe de ton compte <strong>{{brand}}</strong>. Clique sur le bouton ci-dessous pour choisir un nouveau mot de passe.":
    "Hola, {{name}}: has pedido restablecer la contraseña de tu cuenta de <strong>{{brand}}</strong>. Haz clic en el botón de abajo para elegir una nueva contraseña.",
  "Ce lien est valable 1 heure. Si tu n'es pas à l'origine de cette demande, ignore simplement cet email : ton mot de passe restera inchangé.":
    "Este enlace es válido durante 1 hora. Si no has hecho esta solicitud, simplemente ignora este correo: tu contraseña no cambiará.",
  "Choisir un nouveau mot de passe": "Elegir una nueva contraseña",
  "Ton compte a été supprimé": "Tu cuenta ha sido eliminada",
  "Bonjour {{name}},": "Hola, {{name}}:",
  "Nous confirmons que ton compte {{brand}} et les données personnelles associées ont bien été supprimés. Si tu n'es pas à l'origine de cette demande, contacte-nous dès que possible.":
    "Te confirmamos que tu cuenta de {{brand}} y los datos personales asociados se han eliminado. Si no has hecho esta solicitud, contáctanos lo antes posible.",
  "Ton compte Strava est relié ✅": "Tu cuenta de Strava está vinculada ✅",
  "Bonne nouvelle {{name}} : ton compte {{brand}} est maintenant connecté à Strava{{athlete}}. Tes rencontres sportives vont pouvoir laisser une trace sur tes activités.":
    "Buenas noticias, {{name}}: tu cuenta de {{brand}} ya está conectada a Strava{{athlete}}. Tus encuentros deportivos quedarán registrados en tus actividades.",
  "Comment ça marche": "Cómo funciona",
  "Pars en sortie": "Sal a hacer deporte",
  "Rejoins ou organise une activité sur {{brand}} et enregistre-la sur Strava comme d'habitude.":
    "Únete a una actividad u organízala en {{brand}} y regístrala en Strava como siempre.",
  "Valide votre rencontre": "Confirma vuestro encuentro",
  "Après la sortie, ouvre l'activité et appuie sur « Valider notre rencontre ».":
    "Después de la salida, abre la actividad y pulsa «Confirmar nuestro encuentro».",
  "Ton activité est mise à jour": "Tu actividad se actualiza",
  "Elle est renommée avec tes partenaires de sortie, et une petite mention est ajoutée à sa description.":
    "Se renombra con tus compañeros de salida y se añade una pequeña mención a su descripción.",
  "Voir mon profil": "Ver mi perfil",
  "Rien n'est jamais modifié sur Strava sans ton action. Tu peux délier Strava à tout moment depuis ton profil.":
    "Nunca se modifica nada en Strava sin tu intervención. Puedes desvincular Strava en cualquier momento desde tu perfil.",
  "Ce n'est pas toi qui as relié ce compte ? Délie-le depuis ton profil et change ton mot de passe.":
    "¿No has vinculado tú esta cuenta? Desvincúlala desde tu perfil y cambia tu contraseña.",
  // Sports (noms en base)
  Badminton: "Bádminton",
  Basketball: "Baloncesto",
  Boxe: "Boxeo",
  Cyclisme: "Ciclismo",
  Escalade: "Escalada",
  Football: "Fútbol",
  Marche: "Caminata",
  Musculation: "Musculación",
  Natation: "Natación",
  Paddle: "Paddle surf",
  Padel: "Pádel",
  "Pétanque": "Petanca",
  "Randonnée": "Senderismo",
  Tennis: "Tenis",
  VTT: "BTT",
  Volleyball: "Voleibol",
  Roller: "Patinaje",
};

const DICTIONARIES: Record<Language, Record<string, string>> = { fr: {}, es: ES };

export function isLanguage(value: unknown): value is Language {
  return (LANGUAGES as readonly unknown[]).includes(value);
}

/** Traduit une phrase (clé = français) et remplace les {{variables}}. */
export function tr(language: Language, key: string, params: Record<string, string | number> = {}): string {
  const template = DICTIONARIES[language][key] ?? key;
  return template.replace(/\{\{(\w+)\}\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

/** Locale Intl de la langue (dates et heures). */
export function localeOf(language: Language): string {
  return language === "es" ? "es-ES" : "fr-FR";
}

/** Langue de chaque membre (français par défaut, ex. compte introuvable). */
export async function languagesOf(userIds: string[]): Promise<Map<string, Language>> {
  const result = new Map<string, Language>();
  if (userIds.length === 0) return result;
  const rows = await db
    .select({ id: users.id, language: users.language })
    .from(users)
    .where(inArray(users.id, userIds));
  for (const row of rows) result.set(row.id, isLanguage(row.language) ? row.language : "fr");
  return result;
}

export async function languageOf(userId: string): Promise<Language> {
  return (await languagesOf([userId])).get(userId) ?? "fr";
}
