import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { LayoutGrid, Map as MapIcon, MapPin, Navigation, Route as RouteIcon, SlidersHorizontal } from "lucide-react";
import api from "../../lib/axios";
import { useBranding, useTerritory } from "../../contexts/TerritoryContext";
import { useUserLocation } from "../../hooks/useUserLocation";
import type { Coordinates } from "../../lib/geo";
import { territoryRegion } from "../../lib/mapPoints";
import { getIconColor, getSportVisual } from "../../lib/sportVisuals";
import {
  DEFAULT_ROUTE_RADIUS_KM,
  DIFFICULTY_LABELS,
  DIFFICULTY_OPTIONS,
  fetchRoutes,
  ROUTE_RADIUS_OPTIONS,
  ROUTE_SPORT_NAMES,
  TERRAIN_LABELS,
  type RouteFilters,
  type RouteSummary,
  type TerrainKey,
} from "../../lib/routes";
import CitySearch, { type CityChoice } from "../CitySearch/CitySearch";
import RouteCard from "../RouteCard/RouteCard";
import "./RoutesExplorer.scss";

// MapLibre n'est chargé qu'à l'ouverture de la carte.
const RoutesMap = lazy(() => import("../RoutesMap/RoutesMap"));

interface Sport {
  id: string;
  name: string;
}

interface SearchCenter extends Coordinates {
  label: string;
  kind: "territory" | "me" | "city";
}

const DISTANCE_OPTIONS = [
  { key: "lt10", label: "Moins de 10 km", maxKm: 10 },
  { key: "10-20", label: "10 à 20 km", minKm: 10, maxKm: 20 },
  { key: "20-50", label: "20 à 50 km", minKm: 20, maxKm: 50 },
  { key: "gt50", label: "Plus de 50 km", minKm: 50 },
] as const;

const ASCENT_OPTIONS = [300, 800, 1500] as const;
const TERRAIN_OPTIONS: TerrainKey[] = ["paved", "unpaved", "path"];

type DistanceKey = (typeof DISTANCE_OPTIONS)[number]["key"];

interface PanelFilters {
  distance?: DistanceKey;
  maxAscent?: number;
  difficulty?: RouteFilters["difficulty"];
  loop?: boolean;
  terrain?: TerrainKey;
}

/** Onglet « Parcours » de l'Explorer : parcours autour d'un point, liste ou carte. */
export default function RoutesExplorer() {
  const { t } = useTranslation();
  const { territoryName } = useBranding();
  const { activeTerritory } = useTerritory();
  const location = useUserLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const view: "list" | "map" = searchParams.get("vue") === "carte" ? "map" : "list";

  const [center, setCenter] = useState<SearchCenter | null>(null);
  const [radiusKm, setRadiusKm] = useState<number>(DEFAULT_ROUTE_RADIUS_KM);
  const [sportId, setSportId] = useState<string | null>(null);
  const [panel, setPanel] = useState<PanelFilters>({});
  const [panelOpen, setPanelOpen] = useState(false);
  const [sports, setSports] = useState<Sport[]>([]);
  const [routes, setRoutes] = useState<RouteSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Point de départ de la recherche : position déjà autorisée, sinon le
  // centre du territoire actif (jamais de demande d'autorisation imposée).
  useEffect(() => {
    if (location.coords && (!center || center.kind === "territory")) {
      setCenter({ ...location.coords, label: t("Ma position"), kind: "me" });
    } else if (!center && activeTerritory) {
      const region = territoryRegion(activeTerritory.code);
      setCenter({ latitude: region.latitude, longitude: region.longitude, label: territoryName, kind: "territory" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.coords, activeTerritory]);

  useEffect(() => {
    api
      .get<{ sports: Sport[] }>("/api/sports")
      .then((res) => setSports(res.data.sports.filter((sport) => ROUTE_SPORT_NAMES.includes(sport.name))))
      .catch(() => setSports([]));
  }, []);

  const filters = useMemo<RouteFilters>(() => {
    const distance = DISTANCE_OPTIONS.find((option) => option.key === panel.distance);
    return {
      sportId: sportId ?? undefined,
      minKm: distance && "minKm" in distance ? distance.minKm : undefined,
      maxKm: distance && "maxKm" in distance ? distance.maxKm : undefined,
      maxAscent: panel.maxAscent,
      difficulty: panel.difficulty,
      loop: panel.loop,
      terrain: panel.terrain,
    };
  }, [sportId, panel]);

  useEffect(() => {
    if (!center) return;
    let cancelled = false;
    setIsLoading(true);
    setError(null);
    fetchRoutes({ latitude: center.latitude, longitude: center.longitude, radiusKm, filters, limit: 100 })
      .then((result) => !cancelled && setRoutes(result))
      .catch(() => !cancelled && setError(t("Impossible de charger les parcours.")))
      .finally(() => !cancelled && setIsLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center, radiusKm, filters]);

  async function locateMe() {
    const coords = location.coords ?? (await location.locate());
    if (coords) setCenter({ ...coords, label: t("Ma position"), kind: "me" });
  }

  function chooseCity(city: CityChoice) {
    setCenter({ latitude: city.latitude, longitude: city.longitude, label: city.name, kind: "city" });
  }

  function setView(next: "list" | "map") {
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        if (next === "map") params.set("vue", "carte");
        else params.delete("vue");
        return params;
      },
      { replace: true },
    );
  }

  const activeFilterCount = Object.values(panel).filter((value) => value !== undefined).length;
  const togglePanel = <K extends keyof PanelFilters>(key: K, value: PanelFilters[K]) =>
    setPanel((prev) => ({ ...prev, [key]: prev[key] === value ? undefined : value }));

  return (
    <div className="routes-explorer">
      <div className="routes-explorer__where">
        <span className="routes-explorer__center">
          <MapPin size={16} />
          {center ? t("Autour de {{place}}", { place: center.label }) : t("Localisation…")}
        </span>
        <button
          type="button"
          className={`around-toggle${center?.kind === "me" ? " around-toggle--active" : ""}`}
          onClick={() => void locateMe()}
          disabled={location.status === "locating"}
        >
          <Navigation size={16} />
          {location.status === "locating" ? t("Localisation…") : t("Autour de moi")}
        </button>
        {location.status === "denied" && (
          <span className="around-hint">
            {t("Autorise la localisation dans ton navigateur, ou cherche une ville.")}
          </span>
        )}
      </div>

      {/* Ville : recherche dans toutes les communes (pas seulement le département). */}
      <CitySearch onChoose={chooseCity} />

      <div className="container-explorer__filters" role="radiogroup" aria-label={t("Rayon de recherche")}>
        {ROUTE_RADIUS_OPTIONS.map((radius) => (
          <button
            key={radius}
            type="button"
            role="radio"
            aria-checked={radiusKm === radius}
            className={`filter-chip${radiusKm === radius ? " filter-chip--active" : ""}`}
            onClick={() => setRadiusKm(radius)}
          >
            {radius} km
          </button>
        ))}
      </div>

      {sports.length > 0 && (
        <div className="container-explorer__filters container-explorer__filters--scroll">
          <button
            type="button"
            className={`filter-chip${sportId === null ? " filter-chip--active" : ""}`}
            onClick={() => setSportId(null)}
          >
            {t("Tous")}
          </button>
          {sports.map((sport) => {
            const { icon: Icon, color } = getSportVisual(sport.name);
            const isActive = sportId === sport.id;
            return (
              <button
                key={sport.id}
                type="button"
                className={`filter-chip${isActive ? " filter-chip--active" : ""}`}
                style={isActive ? { backgroundColor: color, borderColor: color } : undefined}
                onClick={() => setSportId(sport.id)}
              >
                <Icon size={14} color={isActive ? getIconColor(color) : color} />
                {t(sport.name)}
              </button>
            );
          })}
        </div>
      )}

      <div className="routes-explorer__panel-bar">
        <button
          type="button"
          className={`routes-explorer__panel-toggle${panelOpen ? " routes-explorer__panel-toggle--open" : ""}`}
          aria-expanded={panelOpen}
          onClick={() => setPanelOpen((open) => !open)}
        >
          <SlidersHorizontal size={16} />
          {t("Filtres")}
          {activeFilterCount > 0 && <span className="routes-explorer__badge">{activeFilterCount}</span>}
        </button>
        {activeFilterCount > 0 && (
          <button type="button" className="routes-explorer__reset" onClick={() => setPanel({})}>
            {t("Réinitialiser")}
          </button>
        )}
      </div>

      {panelOpen && (
        <div className="routes-explorer__panel">
          <fieldset>
            <legend>{t("Distance")}</legend>
            <div className="routes-explorer__chips">
              {DISTANCE_OPTIONS.map((option) => (
                <button
                  key={option.key}
                  type="button"
                  aria-pressed={panel.distance === option.key}
                  className={`filter-chip${panel.distance === option.key ? " filter-chip--active" : ""}`}
                  onClick={() => togglePanel("distance", option.key)}
                >
                  {t(option.label)}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>{t("Dénivelé positif")}</legend>
            <div className="routes-explorer__chips">
              {ASCENT_OPTIONS.map((ascent) => (
                <button
                  key={ascent}
                  type="button"
                  aria-pressed={panel.maxAscent === ascent}
                  className={`filter-chip${panel.maxAscent === ascent ? " filter-chip--active" : ""}`}
                  onClick={() => togglePanel("maxAscent", ascent)}
                >
                  {t("Moins de {{meters}} m", { meters: ascent })}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>{t("Difficulté estimée")}</legend>
            <div className="routes-explorer__chips">
              {DIFFICULTY_OPTIONS.map((difficulty) => (
                <button
                  key={difficulty}
                  type="button"
                  aria-pressed={panel.difficulty === difficulty}
                  className={`filter-chip${panel.difficulty === difficulty ? " filter-chip--active" : ""}`}
                  onClick={() => togglePanel("difficulty", difficulty)}
                >
                  {t(DIFFICULTY_LABELS[difficulty])}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>{t("Type de parcours")}</legend>
            <div className="routes-explorer__chips">
              {([true, false] as const).map((loop) => (
                <button
                  key={String(loop)}
                  type="button"
                  aria-pressed={panel.loop === loop}
                  className={`filter-chip${panel.loop === loop ? " filter-chip--active" : ""}`}
                  onClick={() => togglePanel("loop", loop)}
                >
                  {loop ? t("Boucle") : t("Aller simple")}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>{t("Terrain principal")}</legend>
            <div className="routes-explorer__chips">
              {TERRAIN_OPTIONS.map((terrain) => (
                <button
                  key={terrain}
                  type="button"
                  aria-pressed={panel.terrain === terrain}
                  className={`filter-chip${panel.terrain === terrain ? " filter-chip--active" : ""}`}
                  onClick={() => togglePanel("terrain", terrain)}
                >
                  {t(TERRAIN_LABELS[terrain])}
                </button>
              ))}
            </div>
          </fieldset>
        </div>
      )}

      <div className="explorer-view" role="tablist" aria-label={t("Affichage")}>
        <span className="explorer-view__count">
          {isLoading ? t("Recherche…") : t("{{count}} parcours", { count: routes.length })}
        </span>
        <div className="explorer-view__switch">
          {(["list", "map"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              role="tab"
              aria-selected={view === mode}
              className={`explorer-view__button${view === mode ? " explorer-view__button--active" : ""}`}
              onClick={() => setView(mode)}
            >
              {mode === "list" ? <LayoutGrid size={15} strokeWidth={2.4} /> : <MapIcon size={15} strokeWidth={2.4} />}
              {mode === "list" ? t("Liste") : t("Carte")}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <p className="explorer-state routes-explorer__state">{error}</p>
      ) : view === "map" && center ? (
        <Suspense fallback={<p className="explorer-state routes-explorer__state">{t("Chargement de la carte...")}</p>}>
          <RoutesMap
            routes={routes}
            center={center}
            radiusKm={radiusKm}
            onLocate={() => void locateMe()}
            locating={location.status === "locating"}
          />
        </Suspense>
      ) : isLoading ? (
        <p className="explorer-state routes-explorer__state">{t("Chargement des parcours...")}</p>
      ) : routes.length === 0 ? (
        <div className="container-explorer__empty">
          <span className="container-explorer__empty-icon">
            <RouteIcon size={26} />
          </span>
          <h2 className="container-explorer__empty-title">{t("Aucun parcours trouvé")}</h2>
          <p className="container-explorer__empty-text">
            {t("Élargis le rayon de recherche, change de ville ou retire des filtres.")}
          </p>
        </div>
      ) : (
        <div className="routes-explorer__grid">
          {routes.map((route) => (
            <RouteCard key={route.id} route={route} />
          ))}
        </div>
      )}

      <p className="routes-explorer__attribution">
        {t("Itinéraires balisés :")}{" "}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          © {t("contributeurs OpenStreetMap")}
        </a>{" "}
        (ODbL) · {t("Altitudes : {{source}}", { source: "IGN" })}
      </p>
    </div>
  );
}
