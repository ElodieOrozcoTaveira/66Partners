import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { decideAdminRoute, fetchAdminPendingRoutes, type AdminPendingRoute } from "../../../api/adminUsers";
import { RouteSilhouette } from "../../RouteCard/RouteCard";
import { dateTimeFormatter } from "../../../lib/adminLabels";
import { getSportVisual } from "../../../lib/sportVisuals";
import "./AdminPendingRoutes.scss";

/**
 * Parcours générés que des membres proposent à la communauté. Publier les
 * rend visibles de tous (toujours marqués « non vérifié ») ; refuser les
 * remet en privé chez leur auteur.
 */
export default function AdminPendingRoutes() {
  const [routes, setRoutes] = useState<AdminPendingRoute[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoadError(false);
    fetchAdminPendingRoutes()
      .then(setRoutes)
      .catch(() => setLoadError(true));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function decide(route: AdminPendingRoute, decision: "APPROVE" | "REJECT") {
    setPending(route.id);
    setActionError(null);
    try {
      await decideAdminRoute(route.id, decision);
      setRoutes((current) => current?.filter((item) => item.id !== route.id) ?? null);
    } catch {
      setActionError("Impossible d'enregistrer la décision sur ce parcours.");
    } finally {
      setPending(null);
    }
  }

  if (loadError) {
    return (
      <p className="admin-pending-routes__error">
        Impossible de charger les parcours proposés.{" "}
        <button type="button" onClick={load}>
          Réessayer
        </button>
      </p>
    );
  }
  if (!routes || routes.length === 0) return null;

  return (
    <section className="admin-pending-routes">
      <h2>
        Parcours proposés ({routes.length})
      </h2>
      {actionError && <p className="admin-pending-routes__error">{actionError}</p>}
      {routes.map((route) => {
        const mainSports = route.sports.filter((sport) => !sport.derived);
        const { color } = getSportVisual(mainSports[0]?.name ?? route.sports[0]?.name ?? "");
        return (
          <article key={route.id} className="admin-panel admin-pending-routes__item">
            <span className="admin-pending-routes__visual">
              <RouteSilhouette coordinates={route.coordinates} color={color} />
            </span>
            <div className="admin-pending-routes__text">
              <strong>{route.name}</strong>
              <span>
                {mainSports.map((sport) => sport.name).join(" · ")}
                {route.startCity ? ` · ${route.startCity}` : ""} ·{" "}
                {(route.distanceM / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} km
                {route.ascentM !== null ? ` · D+ ${Math.round(route.ascentM)} m` : ""}
                {route.isLoop ? " · boucle" : " · aller simple"}
              </span>
              <span className="admin-pending-routes__meta">
                Proposé par{" "}
                {route.creator ? (
                  <Link to={`/admin/utilisateurs/${route.creator.id}`}>{route.creator.pseudo}</Link>
                ) : (
                  "compte supprimé"
                )}{" "}
                · {dateTimeFormatter.format(new Date(route.proposedAt))}
              </span>
              <div className="admin-pending-routes__actions">
                <button
                  type="button"
                  className="admin-report__action admin-report__action--primary"
                  disabled={pending !== null}
                  onClick={() => void decide(route, "APPROVE")}
                >
                  {pending === route.id ? "..." : "Publier"}
                </button>
                <button
                  type="button"
                  className="admin-report__action"
                  disabled={pending !== null}
                  onClick={() => void decide(route, "REJECT")}
                >
                  Refuser
                </button>
              </div>
            </div>
          </article>
        );
      })}
    </section>
  );
}
