import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";
import "./CitySearch.scss";

export interface CityChoice {
  name: string;
  latitude: number;
  longitude: number;
}

interface CitySuggestion {
  nom: string;
  codeDepartement: string;
  centre?: { coordinates: [number, number] };
}

/** Recherche d'une commune française (API Découpage administratif), toutes communes confondues. */
export default function CitySearch({ onChoose }: { onChoose: (city: CityChoice) => void }) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CitySuggestion[]>([]);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      return;
    }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      const url = new URL("https://geo.api.gouv.fr/communes");
      url.searchParams.set("nom", trimmed);
      url.searchParams.set("fields", "nom,centre,codeDepartement");
      url.searchParams.set("boost", "population");
      url.searchParams.set("limit", "6");
      fetch(url, { signal: controller.signal })
        .then((res) => (res.ok ? (res.json() as Promise<CitySuggestion[]>) : []))
        .then((items) => setResults(items.filter((city) => city.centre)))
        .catch(() => undefined);
    }, 250);
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [query]);

  function choose(city: CitySuggestion) {
    const [longitude, latitude] = city.centre!.coordinates;
    onChoose({ name: city.nom, latitude, longitude });
    setQuery("");
    setResults([]);
  }

  return (
    <div className="city-search">
      <Search size={17} className="city-search__icon" />
      <input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={t("Chercher une ville…")}
        aria-label={t("Chercher une ville")}
        autoComplete="off"
      />
      {results.length > 0 && (
        <ul className="city-search__results" role="listbox">
          {results.map((city) => (
            <li key={`${city.nom}-${city.codeDepartement}`}>
              <button type="button" onClick={() => choose(city)}>
                {city.nom} <span>({city.codeDepartement})</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
