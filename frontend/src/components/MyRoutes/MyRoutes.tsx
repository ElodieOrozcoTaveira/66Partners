import { useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Route as RouteIcon, Sparkles } from "lucide-react";
import { fetchMyRoutes, type RouteSummary } from "../../lib/routes";
import RouteCard from "../RouteCard/RouteCard";
import "../RoutesExplorer/RoutesExplorer.scss";

/** Onglet Parcours › Mes parcours : parcours générés et enregistrés par le membre. */
export default function MyRoutes() {
  const { t } = useTranslation();
  const [routes, setRoutes] = useState<RouteSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchMyRoutes()
      .then(setRoutes)
      .catch(() => setError(t("Impossible de charger tes parcours.")));
  }, [t]);

  if (error) return <p className="explorer-state routes-explorer__state">{error}</p>;
  if (!routes) return <p className="explorer-state routes-explorer__state">{t("Chargement des parcours...")}</p>;

  if (routes.length === 0) {
    return (
      <div className="container-explorer__empty">
        <span className="container-explorer__empty-icon">
          <RouteIcon size={26} />
        </span>
        <h2 className="container-explorer__empty-title">{t("Aucun parcours enregistré")}</h2>
        <p className="container-explorer__empty-text">
          {t("Génère une boucle ou un aller simple, puis enregistre-le pour le retrouver ici.")}
        </p>
        <NavLink to="/explorer?onglet=parcours&section=generer" className="around-toggle around-toggle--active">
          <Sparkles size={16} />
          {t("Générer un parcours")}
        </NavLink>
      </div>
    );
  }

  return (
    <div className="routes-explorer__grid">
      {routes.map((route) => (
        <RouteCard key={route.id} route={route} showDistanceFrom={false} />
      ))}
    </div>
  );
}
