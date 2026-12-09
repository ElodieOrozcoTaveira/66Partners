import { useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowRight } from "lucide-react";
import { useTerritory } from "../../../contexts/TerritoryContext";
import type { Coordinates } from "../../../lib/geo";
import { territoryRegion } from "../../../lib/mapPoints";
import { DEFAULT_ROUTE_RADIUS_KM, fetchRoutes, type RouteSummary } from "../../../lib/routes";
import RouteCard from "../../RouteCard/RouteCard";
import "../ActivitesAutourDeToi/ActivitesAutourDeToi.scss";
import "./ParcoursAutourDeToi.scss";

const COUNT = 6;

/**
 * « Parcours autour de toi » : les parcours les plus proches (position du
 * membre si elle est déjà autorisée, sinon centre du territoire). Rien n'est
 * affiché quand il n'y en a aucun dans le rayon.
 */
export default function ParcoursAutourDeToi({ from }: { from?: Coordinates | null }) {
  const { t } = useTranslation();
  const { activeTerritory } = useTerritory();
  const [routes, setRoutes] = useState<RouteSummary[] | null>(null);

  const center =
    from ?? (activeTerritory ? (({ latitude, longitude }) => ({ latitude, longitude }))(territoryRegion(activeTerritory.code)) : null);

  useEffect(() => {
    if (!center) return;
    let cancelled = false;
    fetchRoutes({ ...center, radiusKm: DEFAULT_ROUTE_RADIUS_KM, filters: {}, limit: COUNT })
      .then((result) => !cancelled && setRoutes(result))
      .catch(() => !cancelled && setRoutes([]));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center?.latitude, center?.longitude]);

  if (!routes || routes.length === 0) return null;

  return (
    <section className="dash-section" aria-labelledby="dash-parcours">
      <div className="dash-section__head">
        <h2 id="dash-parcours" className="dash-section__title">{t("Parcours autour de toi")}</h2>
        <NavLink to="/explorer?onglet=parcours" className="dash-section__link">
          {t("Voir tout")} <ArrowRight size={15} />
        </NavLink>
      </div>
      <div className="dash-carousel dash-carousel--routes">
        {routes.map((route) => (
          <RouteCard key={route.id} route={route} compact showDistanceFrom={!!from} />
        ))}
      </div>
    </section>
  );
}
