import { useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import { Car } from "lucide-react";
import api from "../../../lib/axios";
import { useNotifications } from "../../../contexts/NotificationsContext";
import { useTerritory } from "../../../contexts/TerritoryContext";
import { getIconColor, getSportVisual } from "../../../lib/sportVisuals";
import { formatMonth, formatTime } from "../../../lib/dateFormat";
import { useTranslation } from "react-i18next";
import "./ListingMessages.scss";

interface LastMessage {
  contenu: string | null;
  createdAt: string;
  authorId: string;
}

interface ConversationSummary {
  activityId: string;
  activityTitle: string;
  sportName: string;
  participantsCount: number;
  conversationId: string | null;
  isCarpool: boolean;
  carpoolWithUserId: string | null;
  carpoolWithPseudo: string | null;
  carpoolWithAvatar: string | null;
  lastMessage: LastMessage | null;
  activityStartDate: string;
}

interface ConversationsResponse {
  success: boolean;
  conversations: ConversationSummary[];
}

interface ListingMessagesProps {
  search: string;
}

function formatRelativeDay(dateInput: string): string {
  const date = new Date(dateInput);
  const now = new Date();

  if (date.toDateString() === now.toDateString()) return formatTime(date);

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "Hier";

  const diffDays = Math.floor((now.getTime() - date.getTime()) / 86_400_000);
  if (diffDays >= 0 && diffDays < 7) return `${diffDays}j`;

  return `${date.getDate()} ${formatMonth(date)}`;
}

export default function ListingMessages({ search }: ListingMessagesProps) {
  const { t } = useTranslation();
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const { notifications } = useNotifications();
  const { activeTerritory } = useTerritory();
  const territoryCode = activeTerritory?.code;

  useEffect(() => {
    // territoryCode se résout de façon asynchrone au premier montage (ne pas
    // appeler avant) ET change à chaque switch de territoire : la liste doit
    // alors être rechargée pour ne jamais garder des discussions de l'ancien
    // territoire affichées (cf. audit isolation territoriale de la messagerie).
    if (!territoryCode) return;
    let mounted = true;
    setIsLoading(true);

    api
      .get<ConversationsResponse>("/api/conversations/mine", {
        params: { territory: territoryCode },
      })
      .then((res) => {
        if (mounted) setConversations(res.data.conversations);
      })
      .catch(() => {
        if (mounted) setConversations([]);
      })
      .finally(() => {
        if (mounted) setIsLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [territoryCode]);

  const filtered = conversations.filter((conversation) =>
    conversation.activityTitle.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <div className="container-listingmessages">
      <h2 className="container-listingmessages__h2">{t("Discussions par activité")}</h2>

      {isLoading ? (
        <p className="container-listingmessages__empty">{t("Chargement...")}</p>
      ) : filtered.length === 0 ? (
        <p className="container-listingmessages__empty">
          {conversations.length === 0
            ? t("Rejoins ou organise une activité pour démarrer une discussion.")
            : t("Aucune discussion ne correspond à ta recherche.")}
        </p>
      ) : (
        <div className="container-listingmessages__list">
          {filtered.map((conversation) => {
            const { icon: Icon, color } = getSportVisual(conversation.sportName);
            const unreadCount = notifications.filter(
              (notif) =>
                notif.type === "NEW_MESSAGE" &&
                notif.activityId === conversation.activityId &&
                !notif.estLu,
            ).length;

            return (
              <NavLink
                key={conversation.conversationId ?? conversation.activityId}
                to={
                  conversation.isCarpool
                    ? `/messages/${conversation.activityId}?carpool=${conversation.carpoolWithUserId}`
                    : `/messages/${conversation.activityId}`
                }
                className="listingmessages-item"
              >
                <span
                  className="listingmessages-item__badge"
                  style={{ backgroundColor: color, color: getIconColor(color) }}
                >
                  {conversation.isCarpool ? <Car size={20} strokeWidth={2.2} /> : <Icon size={20} strokeWidth={2.2} />}
                </span>
                <div className="listingmessages-item__body">
                  <h3 className="listingmessages-item__title">
                    {conversation.activityTitle}
                  </h3>
                  <p className="listingmessages-item__meta">
                    {conversation.isCarpool
                      ? `🚗 ${t("Covoiturage avec {{name}}", { name: conversation.carpoolWithPseudo ?? t("un participant") })}`
                      : (conversation.participantsCount > 1 ? t("{{count}} participants", { count: conversation.participantsCount }) : t("{{count}} participant", { count: conversation.participantsCount }))}
                  </p>
                  {conversation.lastMessage ? (
                    <p
                      className={`listingmessages-item__preview${
                        unreadCount > 0 ? " listingmessages-item__preview--unread" : ""
                      }`}
                    >
                      {conversation.lastMessage.contenu}
                    </p>
                  ) : (
                    <p className="listingmessages-item__preview listingmessages-item__preview--empty">
                      {t("Aucun message pour l'instant")}
                    </p>
                  )}
                </div>
                <div className="listingmessages-item__side">
                  {conversation.lastMessage && (
                    <span className="listingmessages-item__time">
                      {formatRelativeDay(conversation.lastMessage.createdAt)}
                    </span>
                  )}
                  {unreadCount > 0 && (
                    <span className="listingmessages-item__unread-badge">
                      {unreadCount > 9 ? "9+" : unreadCount}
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
