import { useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Route as RouteIcon, Sparkles } from "lucide-react";
import { fetchFavoriteRoutes, fetchMyRoutes, type RouteSummary } from "../../lib/routes";
import RouteCard from "../RouteCard/RouteCard";
import "../RoutesExplorer/RoutesExplorer.scss";
import "./MyRoutes.scss";

/** Onglet Parcours › Mes parcours : favoris, puis parcours créés par le membre. */
export default function MyRoutes() {
  const { t } = useTranslation();
  const [mine, setMine] = useState<RouteSummary[] | null>(null);
  const [favorites, setFavorites] = useState<RouteSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([fetchFavoriteRoutes(), fetchMyRoutes()])
      .then(([favoriteRoutes, myRoutes]) => {
        setFavorites(favoriteRoutes);
        setMine(myRoutes);
      })
      .catch(() => setError(t("Impossible de charger tes parcours.")));
  }, [t]);

  if (error) return <p className="explorer-state routes-explorer__state">{error}</p>;
  if (!mine || !favorites) return <p className="explorer-state routes-explorer__state">{t("Chargement des parcours...")}</p>;

  if (mine.length === 0 && favorites.length === 0) {
    return (
      <div className="container-explorer__empty">
        <span className="container-explorer__empty-icon">
          <RouteIcon size={26} />
        </span>
        <h2 className="container-explorer__empty-title">{t("Aucun parcours enregistré")}</h2>
        <p className="container-explorer__empty-text">
          {t("Ajoute des parcours en favori, ou génère une boucle ou un aller simple et enregistre-le pour le retrouver ici.")}
        </p>
        <NavLink to="/explorer?onglet=parcours&section=generer" className="around-toggle around-toggle--active">
          <Sparkles size={16} />
          {t("Générer un parcours")}
        </NavLink>
      </div>
    );
  }

  return (
    <div className="my-routes">
      {favorites.length > 0 && (
        <section>
          <h2 className="my-routes__title">{t("Favoris")}</h2>
          <div className="routes-explorer__grid">
            {favorites.map((route) => (
              <RouteCard key={route.id} route={route} showDistanceFrom={false} />
            ))}
          </div>
        </section>
      )}
      <section>
        <h2 className="my-routes__title">{t("Créés par moi")}</h2>
        {mine.length > 0 ? (
          <div className="routes-explorer__grid">
            {mine.map((route) => (
              <RouteCard key={route.id} route={route} showDistanceFrom={false} />
            ))}
          </div>
        ) : (
          <p className="my-routes__empty">
            {t("Aucun parcours créé pour l'instant.")}{" "}
            <NavLink to="/explorer?onglet=parcours&section=generer">{t("Générer un parcours")}</NavLink>
          </p>
        )}
      </section>
    </div>
  );
}
