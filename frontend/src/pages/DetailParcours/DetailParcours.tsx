import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { NavLink, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { isAxiosError } from "axios";
import { ArrowLeft, ExternalLink, Info, MapPin, MoveRight, Repeat, Trash2 } from "lucide-react";
import ConfirmDialog from "../../components/ConfirmDialog/ConfirmDialog";
import ElevationProfile from "../../components/ElevationProfile/ElevationProfile";
import { RouteInstructions, RouteStats, RouteTerrainBar } from "../../components/RouteFacts/RouteFacts";
import { useBranding } from "../../contexts/TerritoryContext";
import { getIconColor, getSportVisual } from "../../lib/sportVisuals";
import { LEVEL_LABELS } from "../../lib/activityLabels";
import { formatDayMonthYear } from "../../lib/dateFormat";
import {
  deleteRoute,
  DIFFICULTY_LABELS,
  fetchRoute,
  generatedAttribution,
  pointAlong,
  routeTypeLabel,
  type LngLat,
  type RouteDetail,
} from "../../lib/routes";
import "../DetailActivite/DetailActivite.scss";
import "../../components/RouteCard/RouteCard.scss";
import "./DetailParcours.scss";

// MapLibre n'est chargé qu'avec la fiche.
const RouteMap = lazy(() => import("../../components/RouteMap/RouteMap"));

/** Fiche d'un parcours : carte, chiffres, profil, terrain, source. */
export default function DetailParcours() {
  const { t } = useTranslation();
  const { brandName } = useBranding();
  const { id } = useParams<{ id: string }>();
  const [route, setRoute] = useState<RouteDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hoverM, setHoverM] = useState<number | null>(null);
  const navigate = useNavigate();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    setRoute(null);
    setError(null);
    fetchRoute(id)
      .then(setRoute)
      .catch((err) =>
        setError(
          isAxiosError(err) && err.response?.status === 404
            ? t("Ce parcours n'existe pas ou n'est pas visible.")
            : t("Impossible de charger le parcours."),
        ),
      );
  }, [id, t]);

  const highlight = useMemo<LngLat | null>(() => {
    if (!route || hoverM === null || !route.elevationProfile) return null;
    const total = route.elevationProfile[route.elevationProfile.length - 1]?.[0] ?? 0;
    return total > 0 ? pointAlong(route.coordinates, hoverM / total) : null;
  }, [route, hoverM]);

  async function removeRoute() {
    if (!route) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await deleteRoute(route.id);
      navigate("/explorer?onglet=parcours&section=mes-parcours", { replace: true });
    } catch {
      setDeleteError(t("Impossible de supprimer ce parcours."));
      setIsDeleting(false);
    }
  }

  // Retour : « Mes parcours » pour ses propres parcours, la découverte sinon.
  const backTo = route?.isOwner ? "/explorer?onglet=parcours&section=mes-parcours" : "/explorer?onglet=parcours";

  if (error) {
    return (
      <div className="detailactivite-page">
        <p className="detailactivite-page__state">{error}</p>
        <p className="detailactivite-page__state">
          <NavLink to="/explorer?onglet=parcours">{t("Voir les parcours")}</NavLink>
        </p>
      </div>
    );
  }
  if (!route) {
    return (
      <div className="detailactivite-page">
        <p className="detailactivite-page__state">{t("Chargement du parcours...")}</p>
      </div>
    );
  }

  const sport = route.sports[0];
  const { icon: SportIcon, color } = getSportVisual(sport?.name ?? "");
  const updatedAt = route.sourceUpdatedAt ? formatDayMonthYear(new Date(route.sourceUpdatedAt)) : null;

  return (
    <div className="detailactivite-page detailparcours-page">
      <div className="detailactivite-page__cover detailparcours-page__cover">
        <Suspense fallback={null}>
          <RouteMap coordinates={route.coordinates} color={color} isLoop={route.isLoop} highlight={highlight} />
        </Suspense>
        <NavLink to={backTo} className="detailactivite-page__back" aria-label={t("Retour")}>
          <ArrowLeft size={18} strokeWidth={2.2} />
        </NavLink>
        <span className="detailactivite-page__sport-badge" style={{ backgroundColor: color, color: getIconColor(color) }}>
          <SportIcon size={16} />
          {route.sports.map((item) => t(item.name)).join(" · ")}
        </span>
      </div>

      <div className="detailactivite-page__body">
        <h1 className="detailactivite-page__title">{route.name}</h1>
        <p className="detailparcours-page__place">
          <MapPin size={15} />
          {route.startCity ? t("Départ : {{city}}", { city: route.startCity }) : t("Départ non localisé")}
        </p>

        <div className="detailactivite-page__tags">
          {route.difficulty && (
            <span className={`route-difficulty route-difficulty--${route.difficulty.toLowerCase()}`}>
              {t("Difficulté estimée : {{level}}", { level: t(DIFFICULTY_LABELS[route.difficulty]) })}
            </span>
          )}
          <span className="detailparcours-page__tag">
            {route.isLoop ? <Repeat size={13} /> : <MoveRight size={13} />}
            {routeTypeLabel(route.isLoop)}
          </span>
          {!route.verifiedAt && (
            <span className="detailparcours-page__tag">{t("Non vérifié par {{brand}}", { brand: brandName })}</span>
          )}
        </div>

        <RouteStats
          distanceM={route.distanceM}
          ascentM={route.ascentM}
          descentM={route.descentM}
          estimatedDurationMin={route.estimatedDurationMin}
          minAltitudeM={route.minAltitudeM}
          maxAltitudeM={route.maxAltitudeM}
        />
        {route.estimatedDurationMin !== null && (
          <p className="detailparcours-page__hint">
            {t("Durée calculée pour un niveau « {{level}} », sans les pauses.", {
              level: t(LEVEL_LABELS[route.durationLevel]),
            })}
          </p>
        )}

        <section className="detailparcours-page__card" aria-labelledby="profil">
          <h2 id="profil" className="detailparcours-page__card-title">{t("Profil altimétrique")}</h2>
          {route.elevationProfile ? (
            <ElevationProfile profile={route.elevationProfile} color={color} onHover={setHoverM} />
          ) : (
            <p className="detailparcours-page__muted">{t("Altitudes non disponibles pour ce parcours.")}</p>
          )}
        </section>

        {route.terrain && route.terrain.unknown < 100 && (
          <section className="detailparcours-page__card" aria-labelledby="terrain">
            <h2 id="terrain" className="detailparcours-page__card-title">{t("Terrain")}</h2>
            <RouteTerrainBar terrain={route.terrain} />
          </section>
        )}

        {route.instructions && route.instructions.length > 0 && (
          <section className="detailparcours-page__card">
            <RouteInstructions instructions={route.instructions} />
          </section>
        )}

        {route.description && (
          <section className="detailparcours-page__card" aria-labelledby="description">
            <h2 id="description" className="detailparcours-page__card-title">{t("Description")}</h2>
            <p className="detailparcours-page__description">{route.description}</p>
          </section>
        )}

        <section className="detailparcours-page__card detailparcours-page__source" aria-labelledby="source">
          <h2 id="source" className="detailparcours-page__card-title">{t("Source des données")}</h2>
          {route.source === "GENERATED" && (
            <p>
              {t("Tracé calculé automatiquement à partir des données OpenStreetMap. Il n'a été ni balisé ni vérifié sur le terrain : certains passages peuvent être privés, fermés ou impraticables.")}
            </p>
          )}
          {route.source === "OSM" && (
            <p>
              {t("Itinéraire balisé issu d'OpenStreetMap.")}
              {updatedAt && ` ${t("Dernière modification dans OpenStreetMap : {{date}}.", { date: updatedAt })}`}{" "}
              {route.sourceUrl && (
                <a href={route.sourceUrl} target="_blank" rel="noreferrer">
                  {t("Voir sur OpenStreetMap")} <ExternalLink size={12} />
                </a>
              )}
            </p>
          )}
          <p className="detailparcours-page__muted">
            {route.sourceAttribution && (
              <>
                {t("Tracé : {{source}}", {
                  source:
                    route.source === "OSM"
                      ? `© ${t("contributeurs OpenStreetMap")}`
                      : route.source === "GENERATED"
                        ? generatedAttribution()
                        : route.sourceAttribution,
                })}
                {route.sourceLicense && ` (${route.sourceLicense})`}.{" "}
              </>
            )}
            {route.elevationSource && `${t("Altitudes : {{source}}", { source: route.elevationSource })}.`}
          </p>
          <p className="detailparcours-page__warning">
            <Info size={16} />
            {t("Distance, dénivelé, difficulté et durée sont des estimations. Vérifie l'itinéraire, la météo et les conditions sur place avant de partir.")}
          </p>
        </section>

        {route.isOwner && route.visibility !== "PUBLIC" && (
          <button type="button" className="detailparcours-page__delete" onClick={() => setConfirmDelete(true)}>
            <Trash2 size={16} />
            {t("Supprimer ce parcours")}
          </button>
        )}
        <ConfirmDialog
          isOpen={confirmDelete}
          title={t("Supprimer ce parcours ?")}
          description={t("Il sera retiré de tes parcours. Cette action est définitive.")}
          confirmWord={null}
          confirmLabel={t("Supprimer")}
          isSubmitting={isDeleting}
          errorMessage={deleteError}
          onConfirm={() => void removeRoute()}
          onCancel={() => {
            setConfirmDelete(false);
            setDeleteError(null);
          }}
        />
      </div>
    </div>
  );
}
