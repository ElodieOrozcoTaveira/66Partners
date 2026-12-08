import i18n from "../../../i18n";
import { useMemo } from "react";
import { NavLink } from "react-router-dom";
import { Check } from "lucide-react";
import { ACTIVITY_NOTIFICATION_TYPES, useNotifications } from "../../../contexts/NotificationsContext";
import { useBranding } from "../../../contexts/TerritoryContext";
import { getIconColor, getSportVisual } from "../../../lib/sportVisuals";
import {
  formatDayMonth,
  formatRelativeDay,
  formatTime,
  formatWeekdayLong,
  formatWeekdayShort,
} from "../../../lib/dateFormat";
import { useTranslation } from "react-i18next";
import "./ActiviteListing.scss";

export interface ActiviteListItem {
  id: string;
  title: string;
  city: string;
  startDate: string;
  status: string;
  sportName: string;
  participantsCount: number;
  creatorPseudo: string | null;
  creatorAvatar: string | null;
}

interface ActiviteListingProps {
  activities: ActiviteListItem[];
  isLoading: boolean;
  emptyMessage: string;
  /** true : sépare "À venir" / "Passées". false : liste plate (onglet Terminées). */
  splitByDate?: boolean;
}

function participantsLabel(count: number): string {
  return count > 1
    ? i18n.t("{{count}} participants", { count })
    : i18n.t("{{count}} participant", { count });
}

function ActiviteCard({
  activity,
  isPast,
}: {
  activity: ActiviteListItem;
  isPast: boolean;
}) {
  const { t } = useTranslation();
  const { icon: Icon, color } = getSportVisual(activity.sportName);
  const startDate = new Date(activity.startDate);
  const { notifications } = useNotifications();
  const { asset } = useBranding();
  const unreadCount = notifications.filter(
    (notif) =>
      ACTIVITY_NOTIFICATION_TYPES.has(notif.type) &&
      notif.activityId === activity.id &&
      !notif.estLu,
  ).length;

  return (
    <NavLink to={`/activities/${activity.id}`} className="activite-card">
      <span className="activite-card__badge" style={{ backgroundColor: color }}>
        <Icon color={getIconColor(color)} size={20} />
        {unreadCount > 0 && (
          <span className="activite-card__unread-badge">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </span>

      <div className="activite-card__body">
        <h3
          className={`activite-card__title${
            unreadCount > 0 ? " activite-card__title--unread" : ""
          }`}
        >
          {activity.title}
        </h3>
        <p className="activite-card__meta">
          {isPast
            ? `${formatWeekdayShort(startDate)} ${formatDayMonth(startDate)}`
            : `${formatWeekdayLong(startDate)} ${formatTime(startDate)}`}
          {" · "}
          {participantsLabel(activity.participantsCount)}
        </p>
        <span className="activite-card__creator">
          <img
            src={activity.creatorAvatar || asset("avatarDefault")}
            alt={activity.creatorPseudo ?? t("Compte supprimé")}
            className="activite-card__creator-avatar"
          />
          {activity.creatorPseudo
            ? t("Organisée par {{name}}", { name: activity.creatorPseudo })
            : t("Organisateur du compte supprimé")}
        </span>
        {!isPast && (
          <span className="activite-card__pill">{formatRelativeDay(startDate)}</span>
        )}
      </div>

      {isPast && (
        <span className="activite-card__done" aria-label={t("Activité passée")}>
          <Check size={14} strokeWidth={3} />
        </span>
      )}
    </NavLink>
  );
}

export default function ActiviteListing({
  activities,
  isLoading,
  emptyMessage,
  splitByDate = true,
}: ActiviteListingProps) {
  const { t } = useTranslation();
  const { upcoming, past } = useMemo(() => {
    const now = Date.now();
    const sorted = [...activities];

    if (!splitByDate) {
      return {
        upcoming: [] as ActiviteListItem[],
        past: sorted.sort(
          (a, b) => new Date(b.startDate).getTime() - new Date(a.startDate).getTime(),
        ),
      };
    }

    return {
      upcoming: sorted
        .filter((activity) => new Date(activity.startDate).getTime() > now)
        .sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime()),
      past: sorted
        .filter((activity) => new Date(activity.startDate).getTime() <= now)
        .sort((a, b) => new Date(b.startDate).getTime() - new Date(a.startDate).getTime()),
    };
  }, [activities, splitByDate]);

  if (isLoading) {
    return <p className="activite-listing__empty">{t("Chargement...")}</p>;
  }

  if (activities.length === 0) {
    return <p className="activite-listing__empty">{emptyMessage}</p>;
  }

  return (
    <div className="activite-listing">
      {upcoming.length > 0 && (
        <section className="activite-listing__section">
          <h2 className="activite-listing__section-title">{t("À venir")}</h2>
          <div className="activite-listing__list">
            {upcoming.map((activity) => (
              <ActiviteCard key={activity.id} activity={activity} isPast={false} />
            ))}
          </div>
        </section>
      )}

      {past.length > 0 && (
        <section className="activite-listing__section">
          {splitByDate && <h2 className="activite-listing__section-title">{t("Passées")}</h2>}
          <div className="activite-listing__list">
            {past.map((activity) => (
              <ActiviteCard key={activity.id} activity={activity} isPast />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
