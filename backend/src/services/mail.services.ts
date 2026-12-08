import "dotenv/config";
import nodemailer from "nodemailer";
import { welcomeEmailTemplate } from "./emailTemplates/welcome.template.js";
import { verifyEmailTemplate } from "./emailTemplates/verifyEmail.template.js";
import { resetPasswordEmailTemplate } from "./emailTemplates/resetPassword.template.js";
import { accountDeletedEmailTemplate } from "./emailTemplates/accountDeleted.template.js";
import { stravaLinkedEmailTemplate } from "./emailTemplates/stravaLinked.template.js";
import type { TerritoryBrand } from "./territory.services.js";
import { htmlToText } from "../utils/htmlToText.js";
import { isLanguage, tr } from "../utils/i18n.js";
import type { Language } from "../utils/languages.js";

/** Destinataire membre : sa langue (français par défaut). */
type Member = { email: string; pseudo: string; language?: string | null };
const langOf = (user: Member): Language => (isLanguage(user.language) ? user.language : "fr");

// Port 587 + STARTTLS obligatoire plutôt que 465 (SSL implicite) : Hetzner
// bloque le port 465 sortant sur le serveur de prod. requireTLS refuse tout
// envoi si le serveur ne propose pas STARTTLS (jamais d'auth en clair).
const transporter = nodemailer.createTransport({
  host: "ssl0.ovh.net",
  port: 587,
  secure: false,
  requireTLS: true,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASSWORD,
  },
});

/** Envoie l'email avec, en plus du HTML, sa version texte brut (meilleure délivrabilité). */
function sendMail(options: nodemailer.SendMailOptions & { html: string }) {
  return transporter.sendMail({ ...options, text: htmlToText(options.html) });
}

export async function sendWelcomeEmail(
  user: Member,
  brand: TerritoryBrand,
) {
  await sendMail({
    from: `"${brand.brandName}" <${process.env.SMTP_USER}>`,
    replyTo: "contact@66partners.fr",
    to: user.email,
    subject: tr(langOf(user), "Bienvenue sur {{brand}} 🎉", { brand: brand.brandName }),
    html: welcomeEmailTemplate(user.pseudo, brand, langOf(user)),
  });
}

export async function sendVerifyEmail(
  user: Member,
  verifyUrl: string,
  brand: TerritoryBrand,
) {
  await sendMail({
    from: `"${brand.brandName}" <${process.env.SMTP_USER}>`,
    replyTo: "contact@66partners.fr",
    to: user.email,
    subject: tr(langOf(user), "Bienvenue sur {{brand}} : confirme ton adresse email", { brand: brand.brandName }),
    html: verifyEmailTemplate(user.pseudo, verifyUrl, brand, langOf(user)),
  });
}

export async function sendResetPasswordEmail(
  user: Member,
  resetUrl: string,
  brand: TerritoryBrand,
) {
  await sendMail({
    from: `"${brand.brandName}" <${process.env.SMTP_USER}>`,
    replyTo: "contact@66partners.fr",
    to: user.email,
    subject: tr(langOf(user), "Réinitialise ton mot de passe {{brand}}", { brand: brand.brandName }),
    html: resetPasswordEmailTemplate(user.pseudo, resetUrl, brand, langOf(user)),
  });
}

export async function sendAdminResetPasswordEmail(
  resetUrl: string,
  brand: TerritoryBrand,
): Promise<void> {
  const to = process.env.ADMIN_RECOVERY_EMAIL;
  if (!to) return;

  await sendMail({
    from: `"${brand.brandName}" <${process.env.SMTP_USER}>`,
    replyTo: "contact@66partners.fr",
    to,
    subject: `Réinitialise le mot de passe administrateur ${brand.brandName}`,
    html: resetPasswordEmailTemplate("Administrateur", resetUrl, brand),
  });
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const REPORT_REASON_LABELS: Record<string, string> = {
  HARASSMENT: "Harcèlement ou insultes",
  INAPPROPRIATE: "Contenu inapproprié",
  SPAM: "Faux profil ou spam",
  DANGEROUS: "Comportement dangereux",
  OTHER: "Autre",
};

const REPORT_CONTEXT_LABELS: Record<string, string> = {
  PROFILE: "un profil",
  MESSAGE: "un message",
  ACTIVITY: "une activité",
  PHOTO: "une photo",
};

/** Alerte l'admin d'un nouveau signalement (à traiter rapidement, exigence des stores). */
export async function sendReportAlertEmail(report: {
  context: string;
  reason: string;
  details: string | null;
  targetExcerpt: string | null;
  reporter: { pseudo: string } | null;
  reportedUser: { pseudo: string; openReports: number } | null;
}): Promise<void> {
  const to = process.env.ADMIN_RECOVERY_EMAIL;
  if (!to) return;

  const adminUrl = `${process.env.FRONTEND_URL || "http://localhost:5173"}/admin/signalements`;
  const reported = report.reportedUser
    ? `${escapeHtml(report.reportedUser.pseudo)} (${report.reportedUser.openReports} signalement(s) en attente)`
    : "compte supprimé";

  await sendMail({
    from: `"66Partners" <${process.env.SMTP_USER}>`,
    to,
    subject: `Nouveau signalement : ${REPORT_REASON_LABELS[report.reason] ?? report.reason}`,
    html: `
      <h1>Nouveau signalement</h1>
      <p><strong>Contenu :</strong> ${REPORT_CONTEXT_LABELS[report.context] ?? report.context}</p>
      <p><strong>Motif :</strong> ${REPORT_REASON_LABELS[report.reason] ?? report.reason}</p>
      <p><strong>Membre signalé :</strong> ${reported}</p>
      <p><strong>Signalé par :</strong> ${report.reporter ? escapeHtml(report.reporter.pseudo) : "compte supprimé"}</p>
      ${report.targetExcerpt ? `<p><strong>Contenu signalé :</strong><br>${escapeHtml(report.targetExcerpt).replace(/\n/g, "<br>")}</p>` : ""}
      ${report.details ? `<p><strong>Précisions :</strong><br>${escapeHtml(report.details).replace(/\n/g, "<br>")}</p>` : ""}
      <p><a href="${adminUrl}">Traiter le signalement dans l'espace admin</a></p>
    `,
  });
}

export async function sendAccountDeletedEmail(
  user: Member,
  brand: TerritoryBrand,
) {
  await sendMail({
    from: `"${brand.brandName}" <${process.env.SMTP_USER}>`,
    replyTo: "contact@66partners.fr",
    to: user.email,
    subject: tr(langOf(user), "Votre compte {{brand}} a été supprimé", { brand: brand.brandName }),
    html: accountDeletedEmailTemplate(user.pseudo, brand, langOf(user)),
  });
}

export async function sendStravaLinkedEmail(
  user: Member,
  brand: TerritoryBrand,
  athleteName: string | null,
) {
  const frontendUrl = process.env.FRONTEND_URL || "http://localhost:5173";
  await sendMail({
    from: `"${brand.brandName}" <${process.env.SMTP_USER}>`,
    replyTo: "contact@66partners.fr",
    to: user.email,
    subject: tr(langOf(user), "Ton compte Strava est relié à {{brand}}", { brand: brand.brandName }),
    html: stravaLinkedEmailTemplate(user.pseudo, brand, { profileUrl: `${frontendUrl}/profile`, athleteName }, langOf(user)),
  });
}

export async function sendContactEmail(contact: { name: string; email: string; message: string }) {
  await sendMail({
    from: `"66Partners" <${process.env.SMTP_USER}>`,
    replyTo: contact.email,
    to: "contact@66partners.fr",
    subject: `Nouveau message de contact — ${contact.name}`,
    html: `
      <h1>Nouveau message via le formulaire de contact</h1>
      <p><strong>Nom :</strong> ${escapeHtml(contact.name)}</p>
      <p><strong>Email :</strong> ${escapeHtml(contact.email)}</p>
      <p><strong>Message :</strong></p>
      <p>${escapeHtml(contact.message).replace(/\n/g, "<br>")}</p>
    `,
  });
}
