import { useTranslation } from "react-i18next";
import { LANGUAGES, setLanguage, type Language } from "../../i18n";
import "./LanguagePicker.scss";

/** Drapeaux dessinés (les émojis drapeaux ne s'affichent pas sous Windows). */
function Flag({ code }: { code: Language }) {
  if (code === "es") {
    return (
      <svg viewBox="0 0 30 20" aria-hidden="true">
        <rect width="30" height="20" fill="#AA151B" />
        <rect y="5" width="30" height="10" fill="#F1BF00" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 30 20" aria-hidden="true">
      <rect width="10" height="20" fill="#002654" />
      <rect x="10" width="10" height="20" fill="#FFFFFF" />
      <rect x="20" width="10" height="20" fill="#CE1126" />
    </svg>
  );
}

/**
 * Onglets de langue avec drapeau. Changer d'onglet traduit tout de suite
 * l'interface ; le choix est ensuite enregistré avec le compte.
 */
export default function LanguagePicker({ id = "language-picker" }: { id?: string }) {
  const { t, i18n } = useTranslation();

  return (
    <div className="language-picker" role="radiogroup" aria-labelledby={`${id}-label`}>
      <span id={`${id}-label`} className="language-picker__label">
        {t("Langue")}
      </span>
      <div className="language-picker__tabs">
        {LANGUAGES.map((language) => {
          const active = i18n.language === language.code;
          return (
            <button
              key={language.code}
              type="button"
              role="radio"
              aria-checked={active}
              className={`language-picker__tab${active ? " language-picker__tab--active" : ""}`}
              onClick={() => setLanguage(language.code)}
            >
              <span className="language-picker__flag">
                <Flag code={language.code} />
              </span>
              {language.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
