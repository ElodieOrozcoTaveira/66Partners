import { useTranslation } from "react-i18next";

/**
 * Les pages légales restent en français (seule version qui fait foi) :
 * dans une autre langue, un encadré le signale en haut de la page.
 */
export default function LegalLanguageNotice() {
  const { t, i18n } = useTranslation();
  if (i18n.language === "fr") return null;
  return (
    <p className="legal-language-notice" lang={i18n.language} role="note">
      {t("Ce document n'est disponible qu'en français. Seule la version française fait foi.")}
    </p>
  );
}
