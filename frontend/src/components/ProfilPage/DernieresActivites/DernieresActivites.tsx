import { useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import { Check, Flame } from "lucide-react";
import { useTerritory } from "../../../contexts/TerritoryContext";
import api from "../../../lib/axios";
import { getIconColor, getSportVisual } from "../../../lib/sportVisuals";
import { getSportPhoto } from "../../../lib/sportPhotos";
import { formatDayMonthYear } from "../../../lib/dateFormat";
import "./DernieresActivites.scss";
import { useBranding } from "../../../contexts/TerritoryContext";

import { useTranslation } from "react-i18next";
interface Activity {
  id: string;
  title: string;
  city: string;
  startDate: string;
  status: string;
  sportName: string;
  participantsCount: number;
  // Nullable : le créateur a pu supprimer son compte, l'activité reste visible.
  creatorId: string | null;
  creatorPseudo: string | null;
  creatorAvatar: string | null;
}

interface ActivitiesResponse {
  activities: Activity[];
}

interface DernieresActivitesProps {
  userId: string | null;
}

const DISPLAY_COUNT = 3;

const STATUS_INFO: Record<string, { label: string; tone: "done" | "confirmed" | "pending" }> = {
  COMPLETED: { label: "Terminée", tone: "done" },
  CONFIRMED: { label: "Confirmée", tone: "confirmed" },
  PENDING: { label: "En attente", tone: "pending" },
};

export default function DernieresActivites({ userId }: DernieresActivitesProps) {
  const { t } = useTranslation();
  const { asset } = useBranding();
  const { activeTerritory } = useTerritory();
  const territoryCode = activeTerritory?.code;
  const [activities, setActivities] = useState<Activity[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    // territoryCode se résout de façon asynchrone au premier montage : ne
    // pas appeler avant, désormais refusé sans territoire par le backend
    // (cf. audit P-01).
    if (!userId || !territoryCode) return;
    let mounted = true;

    Promise.all([
      api.get<ActivitiesResponse>("/api/activities", {
        params: { territory: territoryCode },
      }),
      api.get<ActivitiesResponse>("/api/activities", {
        params: { participantId: userId, territory: territoryCode },
      }),
    ])
      .then(([allRes, joinedRes]) => {
        if (!mounted) return;
        const organized = allRes.data.activities.filter(
          (a) => a.creatorId === userId && a.status !== "CANCELLED",
        );
        const joined = joinedRes.data.activities.filter((a) => a.status !== "CANCELLED");

        const byId = new Map<string, Activity>();
        [...organized, ...joined].forEach((activity) => byId.set(activity.id, activity));

        const merged = Array.from(byId.values()).sort(
          (a, b) => new Date(b.startDate).getTime() - new Date(a.startDate).getTime(),
        );

        setActivities(merged);
      })
      .catch(() => {
        if (mounted) setActivities([]);
      })
      .finally(() => {
        if (mounted) setIsLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [userId, territoryCode]);

  if (!userId) return null;

  const recent = activities.slice(0, DISPLAY_COUNT);

  return (
    <div className="container-dernieresActivites">
      <div className="container-dernieresActivites__header">
        <h2>
          <Flame size={14} strokeWidth={2.4} />
          {t("Mes dernières activités")}
        </h2>
        <NavLink to="/mesactivités" className="container-dernieresActivites__link">
          {t("Voir tout")}
        </NavLink>
      </div>

      {isLoading ? (
        <p className="container-dernieresActivites__empty">{t("Chargement...")}</p>
      ) : recent.length === 0 ? (
        <p className="container-dernieresActivites__empty">
          {t("Aucune activité pour l'instant.")}
        </p>
      ) : (
        <div className="container-dernieresActivites__list">
          {recent.map((activity) => {
            const { icon: Icon, color } = getSportVisual(activity.sportName);
            const startDate = new Date(activity.startDate);
            const status = STATUS_INFO[activity.status];

            return (
              <NavLink
                key={activity.id}
                to={`/activities/${activity.id}`}
                className="dernieresActivites-card"
              >
                <div className="dernieresActivites-card__photo-wrap">
                  <img
                    src={getSportPhoto(activity.sportName)}
                    alt={t(activity.sportName)}
                    className="dernieresActivites-card__photo"
                  />
                  <span
                    className="dernieresActivites-card__badge"
                    style={{ backgroundColor: color, color: getIconColor(color) }}
                  >
                    <Icon size={14} strokeWidth={2.2} />
                  </span>
                </div>
                <div className="dernieresActivites-card__body">
                  <h3>{activity.title}</h3>
                  <p>
                    {formatDayMonthYear(startDate)} · {(activity.participantsCount > 1 ? t("{{count}} participants", { count: activity.participantsCount }) : t("{{count}} participant", { count: activity.participantsCount }))}
                  </p>
                  <span className="dernieresActivites-card__creator">
                    <img
                      src={activity.creatorAvatar || asset("avatarDefault")}
                      alt={activity.creatorPseudo ?? t("Compte supprimé")}
                      className="dernieresActivites-card__creator-avatar"
                    />
                    {activity.creatorPseudo
                      ? t("Organisée par {{name}}", { name: activity.creatorPseudo })
                      : t("Organisateur du compte supprimé")}
                  </span>
                  {status && (
                    <span
                      className={`dernieresActivites-card__status dernieresActivites-card__status--${status.tone}`}
                    >
                      {status.tone === "done" && <Check size={11} strokeWidth={3} />}
                      {t(status.label)}
                    </span>
                  )}
                </div>
              </NavLink>
            );
          })}
        </div>
      )}
    </div>
  );
}
