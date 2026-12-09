import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { NavLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { isAxiosError } from "axios";
import { Check, Info, MapPin, MoveRight, Navigation, RefreshCw, Repeat, Save, Sparkles } from "lucide-react";
import api from "../../lib/axios";
import { useBranding, useTerritory } from "../../contexts/TerritoryContext";
import { useUserLocation } from "../../hooks/useUserLocation";
import { territoryRegion } from "../../lib/mapPoints";
import { getIconColor, getSportVisual } from "../../lib/sportVisuals";
import { LEVEL_LABELS } from "../../lib/activityLabels";
import {
  DIFFICULTY_LABELS,
  fetchGenerationQuota,
  formatKm,
  generatedAttribution,
  generateRoute,
  GENERATOR_SPORTS,
  pointAlong,
  saveGeneratedRoute,
  type GeneratedRoute,
  type GenerationQuota,
  type LngLat,
  type SportLevel,
} from "../../lib/routes";
import CitySearch, { type CityChoice } from "../CitySearch/CitySearch";
import ElevationProfile from "../ElevationProfile/ElevationProfile";
import RouteExport from "../RouteExport/RouteExport";
import { RouteInstructions, RouteStats, RouteTerrainBar } from "../RouteFacts/RouteFacts";
import "../RouteCard/RouteCard.scss";
import "./RouteGenerator.scss";

// MapLibre n'est chargé qu'à l'ouverture du générateur.
const GeneratorMap = lazy(() => import("./GeneratorMap"));

interface Sport {
  id: string;
  name: string;
}

interface Place {
  point: LngLat;
  label: string;
}

const LEVELS: SportLevel[] = ["BEGINNER", "INTERMEDIATE", "ADVANCED", "EXPERT"];
const DEFAULT_SPORT = "Randonnée";

/** Onglet Parcours › Générer : boucle ou aller simple calculé par openrouteservice. */
export default function RouteGenerator() {
  const { t } = useTranslation();
  const { brandName } = useBranding();
  const { activeTerritory } = useTerritory();
  const location = useUserLocation();

  const [sports, setSports] = useState<Sport[]>([]);
  const [sportId, setSportId] = useState<string | null>(null);
  const [type, setType] = useState<"LOOP" | "ONE_WAY">("LOOP");
  const [distanceKm, setDistanceKm] = useState(GENERATOR_SPORTS[DEFAULT_SPORT]!.default);
  const [level, setLevel] = useState<SportLevel | null>(null);
  const [start, setStart] = useState<Place | null>(null);
  const [end, setEnd] = useState<Place | null>(null);
  const [pickTarget, setPickTarget] = useState<"start" | "end">("start");

  const [quota, setQuota] = useState<GenerationQuota | null>(null);
  const [generation, setGeneration] = useState<GeneratedRoute | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hoverM, setHoverM] = useState<number | null>(null);
  const outputRef = useRef<HTMLDivElement>(null);

  const [name, setName] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<{ sports: Sport[] }>("/api/sports")
      .then((res) => {
        const available = res.data.sports.filter((sport) => GENERATOR_SPORTS[sport.name]);
        setSports(available);
        const initial = available.find((sport) => sport.name === DEFAULT_SPORT) ?? available[0];
        if (initial) setSportId(initial.id);
      })
      .catch(() => setSports([]));
    fetchGenerationQuota()
      .then(setQuota)
      .catch(() => setQuota(null));
  }, []);

  // Départ par défaut : position déjà autorisée (jamais de demande imposée).
  useEffect(() => {
    if (location.coords && !start) {
      setStart({ point: [location.coords.longitude, location.coords.latitude], label: t("Ma position") });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.coords]);

  const sport = sports.find((item) => item.id === sportId) ?? null;
  const bounds = GENERATOR_SPORTS[sport?.name ?? DEFAULT_SPORT]!;
  const { color } = getSportVisual(sport?.name ?? "");
  const mapCenter = useMemo<LngLat>(() => {
    if (start) return start.point;
    const region = activeTerritory ? territoryRegion(activeTerritory.code) : null;
    return region ? [region.longitude, region.latitude] : [2.8956, 42.6986];
    // Centre initial seulement : la carte suit ensuite le départ.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTerritory]);

  // Toute modification de la demande rend le tracé affiché obsolète.
  function resetResult() {
    setGeneration(null);
    setError(null);
    setSavedId(null);
    setSaveError(null);
    setHoverM(null);
  }

  function chooseSport(next: Sport) {
    setSportId(next.id);
    const nextBounds = GENERATOR_SPORTS[next.name]!;
    setDistanceKm(nextBounds.default);
    resetResult();
  }

  function chooseType(next: "LOOP" | "ONE_WAY") {
    setType(next);
    if (next === "LOOP") {
      setEnd(null);
      setPickTarget("start");
    }
    resetResult();
  }

  function pick(point: LngLat) {
    const place = { point, label: t("Point choisi sur la carte") };
    if (pickTarget === "end" && type === "ONE_WAY") setEnd(place);
    else setStart(place);
    resetResult();
  }

  function chooseCity(city: CityChoice) {
    setStart({ point: [city.longitude, city.latitude], label: city.name });
    resetResult();
  }

  async function locateMe() {
    const coords = location.coords ?? (await location.locate());
    if (coords) {
      setStart({ point: [coords.longitude, coords.latitude], label: t("Ma position") });
      resetResult();
    }
  }

  async function run(variant: number) {
    if (!sport || !start) return;
    setIsGenerating(true);
    setError(null);
    setSavedId(null);
    setSaveError(null);
    setHoverM(null);
    try {
      const result = await generateRoute({
        sportId: sport.id,
        type,
        start: { lat: start.point[1], lng: start.point[0] },
        ...(end && type === "ONE_WAY" ? { end: { lat: end.point[1], lng: end.point[0] } } : { distanceKm }),
        ...(level ? { level } : {}),
        variant,
      });
      setGeneration(result);
      setQuota(result.quota);
      // Sur téléphone, le résultat est sous le formulaire : on l'amène à l'écran.
      if (window.matchMedia("(max-width: 767px)").matches) {
        window.setTimeout(() => outputRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
      }
      setSavedId(result.savedRouteId);
      const city = result.startCity ?? start.label;
      setName(
        result.type === "LOOP"
          ? t("Boucle de {{distance}} à {{city}}", { distance: formatKm(result.distanceM), city })
          : t("{{sport}} de {{distance}} depuis {{city}}", {
              sport: t(result.sport.name),
              distance: formatKm(result.distanceM),
              city,
            }),
      );
    } catch (err) {
      setGeneration(null);
      setError(
        isAxiosError(err) && typeof err.response?.data?.message === "string"
          ? err.response.data.message
          : t("Le calcul de parcours est indisponible pour le moment"),
      );
      fetchGenerationQuota()
        .then(setQuota)
        .catch(() => undefined);
    } finally {
      setIsGenerating(false);
    }
  }

  async function save() {
    if (!generation || name.trim().length < 3) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      const route = await saveGeneratedRoute(generation.id, { name: name.trim() });
      setSavedId(route.id);
    } catch (err) {
      setSaveError(
        isAxiosError(err) && typeof err.response?.data?.message === "string"
          ? err.response.data.message
          : t("Impossible d'enregistrer ce parcours."),
      );
    } finally {
      setIsSaving(false);
    }
  }

  const highlight = useMemo<LngLat | null>(() => {
    if (!generation?.elevationProfile || hoverM === null) return null;
    const total = generation.elevationProfile[generation.elevationProfile.length - 1]?.[0] ?? 0;
    return total > 0 ? pointAlong(generation.coordinates, hoverM / total) : null;
  }, [generation, hoverM]);

  const remaining = quota ? Math.max(0, quota.limit - quota.used) : null;
  const unavailable = quota ? !quota.available : false;
  const canGenerate = !!sport && !!start && !isGenerating && remaining !== 0 && !unavailable;
  const gap =
    generation?.requestedDistanceM != null
      ? Math.round(((generation.distanceM - generation.requestedDistanceM) / generation.requestedDistanceM) * 100)
      : null;

  return (
    <div className="route-generator">
      <div className="route-generator__form">
        <fieldset className="route-generator__field">
          <legend>{t("Sport")}</legend>
          <div className="route-generator__chips">
            {sports.map((item) => {
              const { icon: Icon, color: sportColor } = getSportVisual(item.name);
              const isActive = item.id === sportId;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={isActive}
                  className={`filter-chip${isActive ? " filter-chip--active" : ""}`}
                  style={isActive ? { backgroundColor: sportColor, borderColor: sportColor } : undefined}
                  onClick={() => chooseSport(item)}
                >
                  <Icon size={14} color={isActive ? getIconColor(sportColor) : sportColor} />
                  {t(item.name)}
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="route-generator__field">
          <legend>{t("Type de parcours")}</legend>
          <div className="route-generator__chips">
            {(["LOOP", "ONE_WAY"] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={type === option}
                className={`filter-chip${type === option ? " filter-chip--active" : ""}`}
                onClick={() => chooseType(option)}
              >
                {option === "LOOP" ? <Repeat size={14} /> : <MoveRight size={14} />}
                {option === "LOOP" ? t("Boucle") : t("Aller simple")}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="route-generator__field">
          <legend>{t("Départ")}</legend>
          <p className="route-generator__place">
            <MapPin size={15} />
            {start ? start.label : t("Touche la carte, cherche une ville ou utilise ta position.")}
          </p>
          <div className="route-generator__where">
            <button
              type="button"
              className="around-toggle"
              onClick={() => void locateMe()}
              disabled={location.status === "locating"}
            >
              <Navigation size={16} />
              {location.status === "locating" ? t("Localisation…") : t("Ma position")}
            </button>
            {location.status === "denied" && (
              <span className="around-hint">{t("Autorise la localisation dans ton navigateur, ou cherche une ville.")}</span>
            )}
          </div>
          <CitySearch onChoose={chooseCity} />
        </fieldset>

        {type === "ONE_WAY" && (
          <fieldset className="route-generator__field">
            <legend>{t("Arrivée")}</legend>
            <div className="route-generator__chips">
              <button
                type="button"
                aria-pressed={!end && pickTarget === "start"}
                className={`filter-chip${!end && pickTarget === "start" ? " filter-chip--active" : ""}`}
                onClick={() => {
                  setEnd(null);
                  setPickTarget("start");
                  resetResult();
                }}
              >
                {t("Automatique")}
              </button>
              <button
                type="button"
                aria-pressed={!!end || pickTarget === "end"}
                className={`filter-chip${end || pickTarget === "end" ? " filter-chip--active" : ""}`}
                onClick={() => setPickTarget("end")}
              >
                {t("Choisir sur la carte")}
              </button>
            </div>
            {pickTarget === "end" && (
              <p className="route-generator__hint">
                {end
                  ? t("Arrivée placée. Touche la carte pour la déplacer.")
                  : t("Touche la carte pour placer l'arrivée.")}
                {" "}
                <button type="button" className="route-generator__link" onClick={() => setPickTarget("start")}>
                  {t("Déplacer le départ")}
                </button>
              </p>
            )}
          </fieldset>
        )}

        {!(type === "ONE_WAY" && end) && (
          <fieldset className="route-generator__field">
            <legend>
              {t("Distance")} <strong>{formatKm(distanceKm * 1000)}</strong>
            </legend>
            <input
              type="range"
              className="route-generator__range"
              min={bounds.min}
              max={bounds.max}
              step={bounds.step}
              value={distanceKm}
              onChange={(event) => {
                setDistanceKm(Number(event.target.value));
                resetResult();
              }}
              aria-label={t("Distance")}
            />
            <div className="route-generator__range-labels" aria-hidden="true">
              <span>{bounds.min} km</span>
              <span>{bounds.max} km</span>
            </div>
          </fieldset>
        )}

        <fieldset className="route-generator__field">
          <legend>{t("Niveau")}</legend>
          <div className="route-generator__chips">
            <button
              type="button"
              aria-pressed={level === null}
              className={`filter-chip${level === null ? " filter-chip--active" : ""}`}
              onClick={() => {
                setLevel(null);
                resetResult();
              }}
            >
              {t("Celui de mon profil")}
            </button>
            {LEVELS.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={level === option}
                className={`filter-chip${level === option ? " filter-chip--active" : ""}`}
                onClick={() => {
                  setLevel(option);
                  resetResult();
                }}
              >
                {t(LEVEL_LABELS[option])}
              </button>
            ))}
          </div>
          <p className="route-generator__hint">
            {sport && ["Cyclisme", "Gravel", "VTT"].includes(sport.name)
              ? t("À vélo, le niveau règle aussi la préférence pour les pentes.")
              : t("Le niveau sert à estimer la durée.")}
          </p>
        </fieldset>

        <button
          type="button"
          className="route-generator__submit"
          disabled={!canGenerate}
          onClick={() => void run(0)}
        >
          <Sparkles size={18} />
          {isGenerating ? t("Calcul du parcours…") : t("Générer le parcours")}
        </button>
        {remaining !== null && !unavailable && (
          <p className="route-generator__quota">
            {remaining > 1
              ? t("{{count}} générations restantes aujourd'hui", { count: remaining })
              : t("{{count}} génération restante aujourd'hui", { count: remaining })}
          </p>
        )}
        {unavailable && (
          <p className="route-generator__error">{t("Le générateur a atteint sa limite du jour. Reviens demain !")}</p>
        )}
        {error && <p className="route-generator__error" role="alert">{error}</p>}
      </div>

      <div className="route-generator__output" ref={outputRef}>
        <div className="route-generator__map">
          <Suspense fallback={<p className="explorer-state">{t("Chargement de la carte...")}</p>}>
            <GeneratorMap
              center={mapCenter}
              start={start?.point ?? null}
              end={type === "ONE_WAY" ? (end?.point ?? null) : null}
              route={generation?.coordinates ?? null}
              isLoop={generation?.isLoop ?? type === "LOOP"}
              color={color}
              highlight={highlight}
              onPick={pick}
            />
          </Suspense>
        </div>

        {generation && (
          <section className="route-generator__result" aria-live="polite">
            <div className="route-generator__badges">
              {generation.difficulty && (
                <span className={`route-difficulty route-difficulty--${generation.difficulty.toLowerCase()}`}>
                  {t("Difficulté estimée : {{level}}", { level: t(DIFFICULTY_LABELS[generation.difficulty]) })}
                </span>
              )}
              <span className="route-generator__badge">{t("Non vérifié par {{brand}}", { brand: brandName })}</span>
            </div>
            {generation.requestedDistanceM !== null && gap !== null && Math.abs(gap) >= 5 && (
              <p className="route-generator__hint">
                {t("Distance demandée : {{requested}}. Le tracé trouvé fait {{actual}}.", {
                  requested: formatKm(generation.requestedDistanceM),
                  actual: formatKm(generation.distanceM),
                })}
              </p>
            )}

            <RouteStats
              distanceM={generation.distanceM}
              ascentM={generation.ascentM}
              descentM={generation.descentM}
              estimatedDurationMin={generation.estimatedDurationMin}
              minAltitudeM={generation.minAltitudeM}
              maxAltitudeM={generation.maxAltitudeM}
            />
            <p className="detailparcours-page__hint">
              {t("Durée calculée pour un niveau « {{level}} », sans les pauses.", {
                level: t(LEVEL_LABELS[generation.durationLevel]),
              })}
            </p>

            {generation.elevationProfile && (
              <div className="detailparcours-page__card">
                <h3 className="detailparcours-page__card-title">{t("Profil altimétrique")}</h3>
                <ElevationProfile profile={generation.elevationProfile} color={color} onHover={setHoverM} />
              </div>
            )}
            {generation.terrain.unknown < 100 && (
              <div className="detailparcours-page__card">
                <h3 className="detailparcours-page__card-title">{t("Terrain")}</h3>
                <RouteTerrainBar terrain={generation.terrain} />
              </div>
            )}
            {generation.instructions.length > 0 && (
              <div className="detailparcours-page__card">
                <RouteInstructions instructions={generation.instructions} />
              </div>
            )}

            <p className="detailparcours-page__warning">
              <Info size={16} />
              {t("Tracé calculé automatiquement à partir des données OpenStreetMap. Il n'a été ni balisé ni vérifié sur le terrain : certains passages peuvent être privés, fermés ou impraticables.")}
            </p>

            <div className="route-generator__actions">
              <button
                type="button"
                className="route-generator__secondary"
                disabled={!canGenerate}
                onClick={() => void run(generation.variant + 1)}
              >
                <RefreshCw size={16} />
                {t("Générer un autre")}
              </button>
            </div>

            <div className="detailparcours-page__card">
              <h3 className="detailparcours-page__card-title">{t("Emporter ce parcours")}</h3>
              <RouteExport
                gpxPath={`/api/routes/generations/${generation.id}/gpx`}
                gpxParams={name.trim() ? { name: name.trim() } : undefined}
              />
            </div>

            {savedId ? (
              <p className="route-generator__saved">
                <Check size={16} />
                {t("Enregistré dans tes parcours.")}{" "}
                <NavLink to={`/parcours/${savedId}`}>{t("Voir la fiche")}</NavLink>
              </p>
            ) : (
              <form
                className="route-generator__save"
                onSubmit={(event) => {
                  event.preventDefault();
                  void save();
                }}
              >
                <label htmlFor="route-name">{t("Nom du parcours")}</label>
                <div>
                  <input
                    id="route-name"
                    value={name}
                    maxLength={200}
                    onChange={(event) => setName(event.target.value)}
                  />
                  <button type="submit" disabled={isSaving || name.trim().length < 3}>
                    <Save size={16} />
                    {isSaving ? t("Enregistrement…") : t("Enregistrer dans mes parcours")}
                  </button>
                </div>
                <span className="route-generator__hint">{t("Visible par toi seulement.")}</span>
                {saveError && <p className="route-generator__error">{saveError}</p>}
              </form>
            )}

            <p className="routes-explorer__attribution">
              {t("Tracé : {{source}}", { source: generatedAttribution() })} (ODbL)
              {generation.elevationSource && ` · ${t("Altitudes : {{source}}", { source: generation.elevationSource })}`}
            </p>
          </section>
        )}
      </div>
    </div>
  );
}
