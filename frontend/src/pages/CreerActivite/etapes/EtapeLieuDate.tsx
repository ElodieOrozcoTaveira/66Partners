import { useTranslation } from "react-i18next";
import { useEffect, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import {
  preloadVilles,
  searchVilles,
  type VilleSuggestion,
} from "../../../lib/villesInsee";
import { useBranding } from "../../../contexts/TerritoryContext";
import type { CreerActiviteForm } from "../CreerActivite";
import RoutePicker from "../../../components/RoutePicker/RoutePicker";

interface EtapeLieuDateProps {
  form: CreerActiviteForm;
  onChange: (patch: Partial<CreerActiviteForm>) => void;
}

const today = new Date().toISOString().slice(0, 10);

export default function EtapeLieuDate({ form, onChange }: EtapeLieuDateProps) {
  const { t } = useTranslation();
  const { inseeDepartmentCode, territoryName } = useBranding();
  const [suggestions, setSuggestions] = useState<VilleSuggestion[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(0);
  const wrapperRef = useRef<HTMLDivElement>(null);
  // Suggestions seulement après une saisie (pas pour une ville préremplie).
  const hasTypedRef = useRef(false);

  useEffect(() => {
    // La liste des communes du département du territoire actif est chargée
    // une seule fois en amont (cf. lib/villesInsee.ts).
    if (inseeDepartmentCode) preloadVilles(inseeDepartmentCode);
  }, [inseeDepartmentCode]);

  useEffect(() => {
    const query = form.city;
    if (!inseeDepartmentCode || query.trim().length < 2) {
      setSuggestions([]);
      setIsOpen(false);
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => {
      searchVilles(inseeDepartmentCode, query, controller.signal)
        .then((results) => {
          setSuggestions(results);
          setHighlighted(0);
          setIsOpen(hasTypedRef.current);
        })
        .catch(() => {
          /* recherche annulée ou API indisponible : on garde la saisie libre */
        });
    }, 150);

    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.city, inseeDepartmentCode]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  function handleSelect(suggestion: VilleSuggestion) {
    onChange({ city: suggestion.nom, latitude: suggestion.latitude, longitude: suggestion.longitude });
    setSuggestions([]);
    setIsOpen(false);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (!isOpen || suggestions.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlighted((index) => (index + 1) % suggestions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlighted((index) => (index - 1 + suggestions.length) % suggestions.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      handleSelect(suggestions[highlighted]);
    } else if (event.key === "Escape") {
      setIsOpen(false);
    }
  }

  return (
    <div className="etape-fields">
      <div className="etape-field">
        <label className="etape-label" htmlFor="ville">
          {t("Ville")}
        </label>
        <div className="ville-input" ref={wrapperRef}>
          <MapPin size={16} className="ville-input__icon" />
          <input
            id="ville"
            type="text"
            className="etape-input etape-input--with-icon"
            placeholder={t("Rechercher une ville ({{territory}})...", { territory: territoryName })}
            value={form.city}
            autoComplete="off"
            role="combobox"
            aria-expanded={isOpen}
            aria-autocomplete="list"
            onChange={(event) => {
              hasTypedRef.current = true;
              onChange({ city: event.target.value, latitude: null, longitude: null });
            }}
            onFocus={() => suggestions.length > 0 && setIsOpen(true)}
            onKeyDown={handleKeyDown}
          />
          {isOpen && suggestions.length > 0 && (
            <ul className="ville-input__suggestions" role="listbox">
              {suggestions.map((suggestion, index) => (
                <li key={suggestion.nom}>
                  <button
                    type="button"
                    className={
                      "ville-input__suggestion" +
                      (index === highlighted ? " ville-input__suggestion--active" : "")
                    }
                    onMouseEnter={() => setHighlighted(index)}
                    onClick={() => handleSelect(suggestion)}
                  >
                    <span>{suggestion.nom}</span>
                    {suggestion.codePostal && (
                      <span className="ville-input__suggestion-cp">{suggestion.codePostal}</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {isOpen && suggestions.length === 0 && form.city.trim().length >= 2 && (
            <p className="ville-input__empty">{t("Aucune commune trouvée dans ce territoire.")}</p>
          )}
        </div>
        <p className="etape-hint">{t("Recherche des communes du territoire via l'API officielle INSEE.")}</p>
      </div>

      <div className="etape-field">
        <span className="etape-label">{t("Parcours (facultatif)")}</span>
        <RoutePicker
          value={form.route}
          onChange={(route) => {
            if (!route) return onChange({ route: null });
            // Ville et point de départ suivent le parcours, sauf ville déjà choisie.
            const [longitude, latitude] = route.start;
            onChange(
              form.city.trim()
                ? { route }
                : { route, city: route.startCity ?? "", latitude, longitude }
            );
          }}
        />
      </div>

      <div className="etape-field">
        <label className="etape-label" htmlFor="date">
          {t("Date")}
        </label>
        <input
          id="date"
          type="date"
          className="etape-input"
          min={today}
          value={form.date}
          onChange={(event) => onChange({ date: event.target.value })}
        />
      </div>

      <div className="etape-field">
        <label className="etape-label" htmlFor="heure">
          {t("Heure")}
        </label>
        <input
          id="heure"
          type="time"
          className="etape-input"
          value={form.time}
          onChange={(event) => onChange({ time: event.target.value })}
        />
      </div>
    </div>
  );
}
