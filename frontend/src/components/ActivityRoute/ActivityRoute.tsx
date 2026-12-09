import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { fetchRoute, toRouteSummary, type RouteSummary } from "../../lib/routes";
import RouteCard from "../RouteCard/RouteCard";
import "./ActivityRoute.scss";

/** Parcours prévu pour une activité (fiche activité). Rien si introuvable. */
export default function ActivityRoute({ routeId }: { routeId: string }) {
  const { t } = useTranslation();
  const [route, setRoute] = useState<RouteSummary | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchRoute(routeId)
      .then((detail) => !cancelled && setRoute(toRouteSummary(detail)))
      .catch(() => !cancelled && setRoute(null));
    return () => {
      cancelled = true;
    };
  }, [routeId]);

  if (!route) return null;
  return (
    <section className="activity-route">
      <h2>{t("Parcours prévu")}</h2>
      <RouteCard route={route} showDistanceFrom={false} />
    </section>
  );
}
