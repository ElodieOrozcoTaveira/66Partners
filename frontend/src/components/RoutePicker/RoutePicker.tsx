import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Route as RouteIcon, X } from "lucide-react";
import { getSportVisual } from "../../lib/sportVisuals";
import { fetchFavoriteRoutes, fetchMyRoutes, formatKm, type RouteSummary } from "../../lib/routes";
import { RouteSilhouette } from "../RouteCard/RouteCard";
import "./RoutePicker.scss";

interface RoutePickerProps {
  value: RouteSummary | null;
  onChange: (route: RouteSummary | null) => void;
}

function RouteOption({ route }: { route: RouteSummary }) {
  const { color } = getSportVisual(route.sports[0]?.name ?? "");
  return (
    <>
      <span className="route-picker__visual">
        <RouteSilhouette coordinates={route.preview} color={color} />
      </span>
      <span className="route-picker__text">
        <strong>{route.name}</strong>
        <small>
          {formatKm(route.distanceM)}
          {route.startCity ? ` · ${route.startCity}` : ""}
        </small>
      </span>
    </>
  );
}

/** Choix facultatif d'un parcours (favoris et parcours du membre) pour une activité. */
export default function RoutePicker({ value, onChange }: RoutePickerProps) {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const [routes, setRoutes] = useState<RouteSummary[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!isOpen || routes) return;
    Promise.all([fetchFavoriteRoutes(), fetchMyRoutes()])
      .then(([favorites, mine]) => {
        const seen = new Set<string>();
        setRoutes([...favorites, ...mine].filter((route) => !seen.has(route.id) && seen.add(route.id)));
      })
      .catch(() => setFailed(true));
  }, [isOpen, routes]);

  if (value) {
    return (
      <div className="route-picker">
        <div className="route-picker__option route-picker__option--selected">
          <RouteOption route={value} />
          <button type="button" className="route-picker__remove" onClick={() => onChange(null)} aria-label={t("Retirer le parcours")}>
            <X size={16} />
          </button>
        </div>
      </div>
    );
  }

  if (!isOpen) {
    return (
      <button type="button" className="route-picker__open" onClick={() => setIsOpen(true)}>
        <RouteIcon size={16} />
        {t("Associer un parcours")}
      </button>
    );
  }

  return (
    <div className="route-picker">
      {failed && <p className="etape-hint">{t("Impossible de charger tes parcours pour le moment.")}</p>}
      {!failed && !routes && <p className="etape-hint">{t("Chargement...")}</p>}
      {routes && routes.length === 0 && (
        <p className="etape-hint">
          {t("Aucun parcours en favori ni créé par toi. Ajoute-en depuis l'onglet Parcours de l'Explorer.")}
        </p>
      )}
      {routes && routes.length > 0 && (
        <ul className="route-picker__list">
          {routes.map((route) => (
            <li key={route.id}>
              <button
                type="button"
                className="route-picker__option"
                onClick={() => {
                  onChange(route);
                  setIsOpen(false);
                }}
              >
                <RouteOption route={route} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="route-picker__cancel" onClick={() => setIsOpen(false)}>
        {t("Annuler")}
      </button>
    </div>
  );
}
