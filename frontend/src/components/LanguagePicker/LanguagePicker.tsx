import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LANGUAGES, setLanguage, type Language } from "../../i18n";
import "./LanguagePicker.scss";

/** Drapeaux dessinés (les émojis drapeaux ne s'affichent pas sous Windows). */
function Flag({ code }: { code: Language }) {
  if (code === "en") {
    // Union Jack simplifié (lisible à 22 px).
    return (
      <svg viewBox="0 0 60 40" aria-hidden="true">
        <clipPath id="flag-en-clip">
          <rect width="60" height="40" />
        </clipPath>
        <g clipPath="url(#flag-en-clip)">
          <rect width="60" height="40" fill="#012169" />
          <path d="M0 0 60 40M60 0 0 40" stroke="#FFFFFF" strokeWidth="8" />
          <path d="M0 0 60 40M60 0 0 40" stroke="#C8102E" strokeWidth="3" />
          <path d="M30 0v40M0 20h60" stroke="#FFFFFF" strokeWidth="12" />
          <path d="M30 0v40M0 20h60" stroke="#C8102E" strokeWidth="7" />
        </g>
      </svg>
    );
  }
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
 * Petit onglet avec le drapeau de la langue actuelle. Un clic ouvre la liste
 * des langues (drapeau + nom) ; choisir une langue traduit tout de suite
 * l'interface, le choix est ensuite enregistré avec le compte.
 */
export default function LanguagePicker({
  id = "language-picker",
  label,
  onChange,
}: {
  id?: string;
  /** Libellé affiché à gauche (par défaut « Langue »). */
  label?: string;
  /** Appelé après le changement (ex. enregistrer la langue sur le compte). */
  onChange?: (language: Language) => void;
}) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const current = LANGUAGES.find((language) => language.code === i18n.language) ?? LANGUAGES[0];

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        // Ne ferme pas la modale en même temps que la liste.
        event.stopPropagation();
        setOpen(false);
        toggleRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  const choose = (code: Language) => {
    const changed = code !== current.code;
    setLanguage(code);
    setOpen(false);
    if (changed) onChange?.(code);
    toggleRef.current?.focus();
  };

  return (
    <div className="language-picker" ref={rootRef}>
      <span id={`${id}-label`} className="language-picker__label">
        {label ?? t("Langue")}
      </span>
      <div className="language-picker__anchor">
        <button
          ref={toggleRef}
          id={id}
          type="button"
          className={`language-picker__toggle${open ? " language-picker__toggle--open" : ""}`}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-label={`${t("Langue")} : ${current.label}`}
          onClick={() => setOpen((value) => !value)}
        >
          <span className="language-picker__flag">
            <Flag code={current.code} />
          </span>
          <svg className="language-picker__chevron" viewBox="0 0 12 12" aria-hidden="true">
            <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        {open && (
          <ul id={`${id}-list`} className="language-picker__list" role="listbox" aria-labelledby={`${id}-label`}>
            {LANGUAGES.map((language) => {
              const active = language.code === current.code;
              return (
                <li key={language.code} role="presentation">
                  <button
                    type="button"
                    role="option"
                    aria-selected={active}
                    lang={language.code}
                    className={`language-picker__option${active ? " language-picker__option--active" : ""}`}
                    onClick={() => choose(language.code)}
                  >
                    <span className="language-picker__flag">
                      <Flag code={language.code} />
                    </span>
                    {language.label}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
