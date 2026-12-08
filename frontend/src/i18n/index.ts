import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./en.json";
import es from "./es.json";

/**
 * Traductions de l'interface.
 *
 * Le texte français sert de clé : `t("Créer mon compte")` affiche le texte
 * tel quel en français, et sa traduction si elle existe dans `es.json` /
 * `en.json`. Un
 * texte pas encore traduit reste donc en français (jamais vide), ce qui
 * permet de traduire le site page par page. Variables : `{{brand}}`, etc.
 */
export const LANGUAGES = [
  { code: "fr", label: "Français" },
  { code: "es", label: "Español" },
  { code: "en", label: "English" },
] as const;

export type Language = (typeof LANGUAGES)[number]["code"];

const STORAGE_KEY = "66partners-language";

function isLanguage(value: unknown): value is Language {
  return LANGUAGES.some((language) => language.code === value);
}

/** Choix mémorisé sur l'appareil ; sinon français (langue par défaut). */
function initialLanguage(): Language {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (isLanguage(stored)) return stored;
  } catch {
    // stockage indisponible (navigation privée) : français
  }
  return "fr";
}

void i18n.use(initReactI18next).init({
  resources: { es: { translation: es }, en: { translation: en } },
  lng: initialLanguage(),
  fallbackLng: false,
  // Clés = phrases françaises : pas de séparateurs (« . » et « : » y sont courants).
  keySeparator: false,
  nsSeparator: false,
  returnEmptyString: false,
  interpolation: { escapeValue: false },
});

document.documentElement.lang = i18n.language;

/** Change la langue de l'interface et la mémorise sur l'appareil. */
export function setLanguage(language: string | null | undefined): void {
  if (!isLanguage(language) || i18n.language === language) return;
  void i18n.changeLanguage(language);
  document.documentElement.lang = language;
  try {
    localStorage.setItem(STORAGE_KEY, language);
  } catch {
    // stockage indisponible : la langue vaut pour cette visite
  }
}

export function currentLanguage(): Language {
  return isLanguage(i18n.language) ? i18n.language : "fr";
}

const LOCALES: Record<Language, string> = { fr: "fr-FR", es: "es-ES", en: "en-GB" };

/** Locale Intl de la langue actuelle (dates, heures, nombres). */
export function currentLocale(): string {
  return LOCALES[currentLanguage()];
}

export default i18n;
