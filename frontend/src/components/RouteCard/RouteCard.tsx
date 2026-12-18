import { NavLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Clock, MapPin, MoveRight, Repeat, TrendingUp } from "lucide-react";
import { getSportVisual } from "../../lib/sportVisuals";
import {
  DIFFICULTY_LABELS,
  formatDuration,
  formatKm,
  formatMeters,
  type LngLat,
  type RouteSummary,
} from "../../lib/routes";
import RouteMapPreview from "./RouteMapPreview";
import "./RouteCard.scss";

/** Silhouette du tracé (SVG), à l'échelle, sans fond de carte. */
export function RouteSilhouette({ coordinates, color }: { coordinates: LngLat[]; color: string }) {
  if (coordinates.length < 2) return null;
  const midLat = coordinates.reduce((sum, [, lat]) => sum + lat, 0) / coordinates.length;
  const scaleX = Math.cos((midLat * Math.PI) / 180);
  const points = coordinates.map(([lon, lat]) => [lon * scaleX, -lat] as const);
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const size = Math.max(Math.max(...xs) - minX, Math.max(...ys) - minY) || 1;
  const pad = size * 0.12;
  const path = points.map(([x, y], index) => `${index ? "L" : "M"}${(x - minX).toFixed(6)} ${(y - minY).toFixed(6)}`).join("");
  const [startX, startY] = points[0]!;
  return (
    <svg
      className="route-silhouette"
      viewBox={`${-pad} ${-pad} ${size + 2 * pad} ${size + 2 * pad}`}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      <path d={path} fill="none" stroke={color} strokeWidth={size * 0.035} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={startX - minX} cy={startY - minY} r={size * 0.05} fill="#ffffff" stroke={color} strokeWidth={size * 0.025} />
    </svg>
  );
}

interface RouteCardProps {
  route: RouteSummary;
  /** Afficher la distance entre le point de recherche et le départ. */
  showDistanceFrom?: boolean;
  compact?: boolean;
}

/** Carte d'un parcours dans la liste « Parcours » de l'Explorer. */
export default function RouteCard({ route, showDistanceFrom = true, compact = false }: RouteCardProps) {
  const { t } = useTranslation();
  const sport = route.sports[0];
  const mainSports = route.sports.filter((item) => !item.derived);
  const derivedSports = mainSports.length ? route.sports.filter((item) => item.derived) : [];
  const { icon: SportIcon, color } = getSportVisual(sport?.name ?? "");

  return (
    <NavLink to={`/parcours/${route.id}`} className={`route-card${compact ? " route-card--compact" : ""}`}>
      <span className="route-card__visual" style={{ "--sport": color } as React.CSSProperties}>
        <RouteMapPreview coordinates={route.preview} color={color} />
        <span className="route-card__credit">© IGN</span>
      </span>
      <span className="route-card__body">
        <span className="route-card__sport" style={{ color }}>
          <SportIcon size={13} strokeWidth={2.6} />
          {(mainSports.length ? mainSports : route.sports).map((item) => t(item.name)).join(" · ")}
        </span>
        <span className="route-card__title">{route.name}</span>
        <span className="route-card__place">
          <MapPin size={13} />
          {route.startCity ?? t("Départ non localisé")}
          {showDistanceFrom &&
            route.distanceFromSearchM !== null &&
            ` · ${t("à {{distance}}", { distance: formatKm(route.distanceFromSearchM) })}`}
        </span>
        <span className="route-card__stats">
          <span>
            {route.isLoop ? <Repeat size={14} /> : <MoveRight size={14} />}
            {formatKm(route.distanceM)}
          </span>
          {route.ascentM !== null && (
            <span>
              <TrendingUp size={14} />
              {formatMeters(route.ascentM)}
            </span>
          )}
          {route.estimatedDurationMin !== null && (
            <span title={t("Durée indicative selon ton niveau")}>
              <Clock size={14} />≈ {formatDuration(route.estimatedDurationMin)}
            </span>
          )}
        </span>
        {(route.difficulty || route.source === "GENERATED" || route.visibility === "PENDING" || derivedSports.length > 0) && (
          <span className="route-card__tags">
            {route.difficulty && (
              <span className={`route-difficulty route-difficulty--${route.difficulty.toLowerCase()}`}>
                {t(DIFFICULTY_LABELS[route.difficulty])}
              </span>
            )}
            {derivedSports.length > 0 && (
              <span className="route-card__tag" title={t("Estimation d'après la distance, le dénivelé et le terrain")}>
                {t("convient aussi : {{sports}}", { sports: derivedSports.map((item) => t(item.name)).join(", ") })}
              </span>
            )}
            {route.source === "GENERATED" && <span className="route-card__tag">{t("Généré")}</span>}
            {route.visibility === "PRIVATE" && <span className="route-card__tag">{t("Privé")}</span>}
            {route.visibility === "PENDING" && <span className="route-card__tag">{t("En attente de validation")}</span>}
          </span>
        )}
      </span>
    </NavLink>
  );
}
