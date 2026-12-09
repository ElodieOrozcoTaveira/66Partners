import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { NavLink, useNavigate, useParams } from "react-router-dom";
import { isAxiosError } from "axios";
import { ArrowLeft, Calendar, Car, Check, Clock, Flag, MapPin, Plus, Trash2, Users, X } from "lucide-react";
import api from "../../lib/axios";
import { useAuth } from "../../contexts/AuthContext";
import { ACTIVITY_NOTIFICATION_TYPES, useNotifications } from "../../contexts/NotificationsContext";
import { getIconColor, getSportVisual } from "../../lib/sportVisuals";
import { getSportPhoto } from "../../lib/sportPhotos";
import { LEVEL_LABELS, type ActivityLevel } from "../../lib/activityLabels";
import { formatStartsIn, formatTime, formatWeekdayLong, formatDayMonth } from "../../lib/dateFormat";
import Celebration from "../../components/Celebration/Celebration";
import ConfirmDialog from "../../components/ConfirmDialog/ConfirmDialog";
import ModerationCard from "../../components/Moderation/ModerationCard";
import ReportDialog from "../../components/Moderation/ReportDialog";
import type { ReportTarget } from "../../api/moderation";
import "./DetailActivite.scss";
import { useTranslation } from "react-i18next";
import { useBranding } from "../../contexts/TerritoryContext";
import ModaleGenre from "../../components/ModaleGenre/ModaleGenre";
import { STRAVA_ENABLED } from "../../lib/features";
import { compressImage } from "../../lib/compressImage";
import { toast } from "../../lib/toast";
import ActivityRoute from "../../components/ActivityRoute/ActivityRoute";

const StravaMeeting = STRAVA_ENABLED
  ? lazy(() => import("../../components/StravaMeeting/StravaMeeting"))
  : null;
const StravaRouteLink = STRAVA_ENABLED
  ? lazy(() => import("../../components/StravaMeeting/StravaRouteLink"))
  : null;
import {
  AUDIENCE_LABELS,
  AUDIENCE_RESERVED_LABELS,
  canJoinAudience,
  type ActivityAudience,
} from "../../lib/audience";

type ActivityStatus = "PENDING" | "CONFIRMED" | "CANCELLED" | "COMPLETED";

interface ActivityDetail {
  id: string;
  title: string;
  description: string | null;
  city: string;
  startDate: string;
  levelRequired: ActivityLevel;
  maxParticipants: number;
  participantsCount: number;
  status: ActivityStatus;
  sportId: string;
  sportName: string;
  // Nullable : le créateur a pu supprimer son compte (cf. chantier
  // suppression de compte) — l'activité reste visible, sans créateur.
  creatorId: string | null;
  creatorPseudo: string | null;
  creatorAvatar: string | null;
  carpoolEnabled: boolean;
  audience: ActivityAudience;
  routeId: string | null;
}

interface Photo {
  id: string;
  activityId: string;
  uploaderId: string;
  url: string;
  createdAt: string;
  authorPseudo: string;
  authorAvatar: string | null;
}

type ParticipationStatus = "PENDING" | "ACCEPTED" | "REFUSED";

interface MyParticipation {
  id: string;
  status: ParticipationStatus;
  carpoolRequested: boolean;
}

interface ParticipationRequest {
  id: string;
  userId: string;
  status: ParticipationStatus;
  carpoolRequested: boolean;
  userPseudo: string;
  userAvatar: string | null;
}

export default function DetailActivite() {
  const { t } = useTranslation();
  const { asset } = useBranding();
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const { notifications, markManyAsRead } = useNotifications();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [activity, setActivity] = useState<ActivityDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const [photos, setPhotos] = useState<Photo[]>([]);
  const [canSeePhotos, setCanSeePhotos] = useState(false);
  const [photosLoading, setPhotosLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);

  const [myParticipation, setMyParticipation] = useState<MyParticipation | null>(null);
  const [isJoining, setIsJoining] = useState(false);
  // Célébration après une demande envoyée (comme l'app mobile).
  const [showCelebration, setShowCelebration] = useState(false);
  const [isGenderModalOpen, setIsGenderModalOpen] = useState(false);
  const [requests, setRequests] = useState<ParticipationRequest[]>([]);
  const [participants, setParticipants] = useState<ParticipationRequest[]>([]);
  const [isTogglingCarpool, setIsTogglingCarpool] = useState(false);

  useEffect(() => {
    if (!id) return;
    let mounted = true;

    api
      .get<{ activity: ActivityDetail }>(`/api/activities/${id}`)
      .then((res) => {
        if (mounted) setActivity(res.data.activity);
      })
      .catch(() => {
        if (mounted) setNotFound(true);
      })
      .finally(() => {
        if (mounted) setIsLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [id]);

  // Visiter cette activité vaut acquittement de ses notifications "activité"
  // (demande de participation reçue / acceptée) : son badge dans la liste
  // Mes activités se vide, sans toucher aux notifications des autres.
  useEffect(() => {
    if (!id) return;
    const unreadActivityIds = notifications
      .filter(
        (notif) => ACTIVITY_NOTIFICATION_TYPES.has(notif.type) && notif.activityId === id && !notif.estLu,
      )
      .map((notif) => notif.id);
    if (unreadActivityIds.length > 0) markManyAsRead(unreadActivityIds);
  }, [id, notifications, markManyAsRead]);

  const loadPhotos = useCallback(() => {
    if (!id) return;
    setPhotosLoading(true);

    api
      .get<{ photos: Photo[] }>(`/api/activities/${id}/photos`)
      .then((res) => {
        setPhotos(res.data.photos);
        setCanSeePhotos(true);
      })
      .catch(() => {
        setCanSeePhotos(false);
      })
      .finally(() => {
        setPhotosLoading(false);
      });
  }, [id]);

  useEffect(() => {
    loadPhotos();
  }, [loadPhotos]);

  const isCreator = Boolean(activity && user && activity.creatorId === user.id);

  useEffect(() => {
    if (!activity || !id || !user) return;

    if (activity.creatorId === user.id) {
      api
        .get<{ participations: ParticipationRequest[] }>(
          `/api/activities/${id}/participations`,
        )
        .then((res) => setRequests(res.data.participations))
        .catch(() => setRequests([]));
    } else {
      api
        .get<{ participation: MyParticipation | null }>(
          `/api/activities/${id}/my-participation`,
        )
        .then((res) => setMyParticipation(res.data.participation))
        .catch(() => setMyParticipation(null));
    }
  }, [activity, id, user]);

  // Un participant accepté peut voir la liste des autres participants (avec
  // qui il va pratiquer) — jamais les demandes en attente/refusées d'autrui ;
  // le backend applique la même restriction côté serveur (voir
  // ParticipationService.listForActivity).
  useEffect(() => {
    if (!activity || !id || !user || isCreator) {
      setParticipants([]);
      return;
    }
    if (myParticipation?.status !== "ACCEPTED") {
      setParticipants([]);
      return;
    }

    api
      .get<{ participations: ParticipationRequest[] }>(
        `/api/activities/${id}/participations`,
      )
      .then((res) => setParticipants(res.data.participations))
      .catch(() => setParticipants([]));
  }, [activity, id, user, isCreator, myParticipation]);

  async function handleJoin() {
    if (!id) return;
    setIsJoining(true);
    try {
      const res = await api.post<{ participation: MyParticipation }>(
        `/api/activities/${id}/join`,
      );
      setMyParticipation(res.data.participation);
      setShowCelebration(true);
    } catch (err) {
      const data = isAxiosError<{ code?: string; message?: string }>(err) ? err.response?.data : undefined;
      if (data?.code === "GENDER_REQUIRED") {
        // Activité réservée, genre pas encore renseigné : on le demande puis on relance.
        setIsGenderModalOpen(true);
        return;
      }
      console.error(
        "DetailActivite: failed to join activity",
        err instanceof Error ? err.message : "Erreur inconnue",
      );
      toast.error(
        data?.code === "AUDIENCE_RESTRICTED" && data.message
          ? t(data.message)
          : t("Impossible d'envoyer la demande de participation.")
      );
    } finally {
      setIsJoining(false);
    }
  }

  async function handleCancelParticipation() {
    if (!myParticipation) return;
    const previous = myParticipation;
    setMyParticipation(null);
    try {
      await api.delete(`/api/participations/${previous.id}`);
    } catch (err) {
      console.error(
        "DetailActivite: failed to cancel participation",
        err instanceof Error ? err.message : "Erreur inconnue",
      );
      setMyParticipation(previous);
    }
  }

  async function handleToggleCarpool() {
    if (!id || !myParticipation) return;
    const wantsCarpool = !myParticipation.carpoolRequested;

    setIsTogglingCarpool(true);
    try {
      if (wantsCarpool) {
        await api.post(`/api/activities/${id}/carpool`);
      } else {
        await api.delete(`/api/activities/${id}/carpool`);
      }
      setMyParticipation((prev) => (prev ? { ...prev, carpoolRequested: wantsCarpool } : prev));
    } catch (err) {
      console.error(
        "DetailActivite: failed to toggle carpool",
        err instanceof Error ? err.message : "Erreur inconnue",
      );
      toast.error(t("Impossible de mettre à jour le covoiturage."));
    } finally {
      setIsTogglingCarpool(false);
    }
  }

  async function handleAcceptRequest(participationId: string) {
    try {
      await api.put(`/api/participations/${participationId}/accept`);
      setRequests((prev) =>
        prev.map((request) =>
          request.id === participationId
            ? { ...request, status: "ACCEPTED" }
            : request,
        ),
      );
      setActivity((prev) =>
        prev ? { ...prev, participantsCount: prev.participantsCount + 1 } : prev,
      );
    } catch (err) {
      console.error(
        "DetailActivite: failed to accept request",
        err instanceof Error ? err.message : "Erreur inconnue",
      );
      toast.error(t("Impossible d'accepter cette demande."));
    }
  }

  async function handleRefuseRequest(participationId: string) {
    try {
      await api.put(`/api/participations/${participationId}/refuse`);
      setRequests((prev) =>
        prev.map((request) =>
          request.id === participationId
            ? { ...request, status: "REFUSED" }
            : request,
        ),
      );
    } catch (err) {
      console.error(
        "DetailActivite: failed to refuse request",
        err instanceof Error ? err.message : "Erreur inconnue",
      );
      toast.error(t("Impossible de refuser cette demande."));
    }
  }

  async function handleUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !id) return;

    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", await compressImage(file));
      await api.post(`/api/activities/${id}/photos`, formData, {
        headers: { "Content-Type": undefined },
      });
      loadPhotos();
    } catch (err) {
      console.error(
        "DetailActivite: failed to upload photo",
        err instanceof Error ? err.message : "Erreur inconnue",
      );
      toast.error(t("La photo n'a pas pu être envoyée."));
    } finally {
      setIsUploading(false);
    }
  }

  async function handleDelete(photoId: string) {
    setPhotos((prev) => prev.filter((photo) => photo.id !== photoId));
    try {
      await api.delete(`/api/activity-photos/${photoId}`);
    } catch (err) {
      console.error(
        "DetailActivite: failed to delete photo",
        err instanceof Error ? err.message : "Erreur inconnue",
      );
      loadPhotos();
    }
  }

  async function handleDeleteActivity() {
    if (!id) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await api.delete(`/api/activities/${id}`);
      navigate("/mesactivités", { replace: true });
    } catch (err) {
      console.error(
        "DetailActivite: failed to delete activity",
        err instanceof Error ? err.message : "Erreur inconnue",
      );
      const message =
        isAxiosError<{ message?: string }>(err) && err.response?.data?.message
          ? t(err.response.data.message)
          : t("Impossible de supprimer l'activité pour le moment. Réessaie plus tard.");
      setDeleteError(message);
      setIsDeleting(false);
    }
  }

  if (isLoading) {
    return (
      <div className="detailactivite-page">
        <p className="detailactivite-page__state">{t("Chargement...")}</p>
      </div>
    );
  }

  if (notFound || !activity) {
    return (
      <div className="detailactivite-page">
        <p className="detailactivite-page__state">{t("Activité introuvable.")}</p>
      </div>
    );
  }

  const { icon: Icon, color } = getSportVisual(activity.sportName);
  const startDate = new Date(activity.startDate);
  const hasEnded = startDate.getTime() < Date.now();

  return (
    <div className="detailactivite-page">
      <div className="detailactivite-page__cover">
        <img src={getSportPhoto(activity.sportName)} alt={t(activity.sportName)} />
        <div className="detailactivite-page__cover-overlay" />
        <NavLink to="/explorer" className="detailactivite-page__back" aria-label={t("Retour")}>
          <ArrowLeft size={18} strokeWidth={2.2} />
        </NavLink>
        <span
          className="detailactivite-page__sport-badge"
          style={{ backgroundColor: color, color: getIconColor(color) }}
        >
          <Icon size={16} />
          {t(activity.sportName)}
        </span>
        {!hasEnded && activity.status !== "CANCELLED" ? (
          <span className="detailactivite-page__countdown">
            <Clock size={14} /> {formatStartsIn(startDate)}
          </span>
        ) : null}
      </div>

      <div className="detailactivite-page__body">
        <h1 className="detailactivite-page__title">{activity.title}</h1>

        <div className="detailactivite-page__tags">
          <span className="detailactivite-page__level">
            {t(LEVEL_LABELS[activity.levelRequired])}
          </span>
          {activity.audience !== "ALL" && (
            <span className="detailactivite-page__level detailactivite-page__level--audience">
              {t(AUDIENCE_LABELS[activity.audience])}
            </span>
          )}
          {StravaRouteLink && id && hasEnded && (isCreator || myParticipation?.status === "ACCEPTED") && (
            <Suspense fallback={null}>
              <StravaRouteLink activityId={id} />
            </Suspense>
          )}
        </div>

        {/* Infos clés en carte (comme l'app mobile) : quand, où, participants. */}
        <div className="detailactivite-page__info">
          <div className="detailactivite-page__info-row">
            <span className="detailactivite-page__info-icon">
              <Calendar size={18} />
            </span>
            <div>
              <span className="detailactivite-page__info-label">{t("Quand")}</span>
              <span className="detailactivite-page__info-value">
                {formatWeekdayLong(startDate)} {formatDayMonth(startDate)} · {formatTime(startDate)}
              </span>
            </div>
          </div>
          <div className="detailactivite-page__info-row">
            <span className="detailactivite-page__info-icon">
              <MapPin size={18} />
            </span>
            <div>
              <span className="detailactivite-page__info-label">{t("Où")}</span>
              <span className="detailactivite-page__info-value">{activity.city}</span>
            </div>
          </div>
          <div className="detailactivite-page__info-row">
            <span className="detailactivite-page__info-icon">
              <Users size={18} />
            </span>
            <div className="detailactivite-page__info-grow">
              <span className="detailactivite-page__info-label">{t("Participants")}</span>
              <span className="detailactivite-page__info-value">
                {activity.participantsCount}/{activity.maxParticipants}
                {activity.participantsCount < activity.maxParticipants
                  ? ` · ${
                      activity.maxParticipants - activity.participantsCount > 1
                        ? t("{{count}} places restantes", { count: activity.maxParticipants - activity.participantsCount })
                        : t("{{count}} place restante", { count: activity.maxParticipants - activity.participantsCount })
                    }`
                  : ` · ${t("Complet")}`}
              </span>
              <span className="detailactivite-page__gauge" aria-hidden="true">
                <span
                  style={{
                    width: `${Math.max(Math.min(1, activity.participantsCount / Math.max(1, activity.maxParticipants)), 0.04) * 100}%`,
                  }}
                />
              </span>
            </div>
          </div>
        </div>

        <NavLink
          to={activity.creatorId ? `/profile/${activity.creatorId}` : "#"}
          className="detailactivite-page__creator"
          onClick={(event) => {
            if (!activity.creatorId) event.preventDefault();
          }}
        >
          <img
            src={activity.creatorAvatar || asset("avatarDefault")}
            alt={activity.creatorPseudo ?? t("Compte supprimé")}
            className="detailactivite-page__creator-avatar"
          />
          {activity.creatorPseudo
            ? t("Organisée par {{name}}", { name: activity.creatorPseudo })
            : t("Organisateur du compte supprimé")}
        </NavLink>

        {StravaMeeting &&
          id &&
          hasEnded &&
          activity.status !== "CANCELLED" &&
          (isCreator
            ? requests.some((request) => request.status === "ACCEPTED")
            : myParticipation?.status === "ACCEPTED") && (
            <Suspense fallback={null}>
              <StravaMeeting activityId={id} />
            </Suspense>
          )}

        {isCreator ? (
          <section className="detailactivite-page__requests">
            <h2>{t("Demandes de participation")}</h2>
            {requests.filter((r) => r.status !== "REFUSED").length === 0 ? (
              <p className="detailactivite-page__requests-empty">
                {t("Aucune demande pour l'instant.")}
              </p>
            ) : (
              <div className="detailactivite-page__requests-list">
                {requests
                  .filter((request) => request.status !== "REFUSED")
                  .map((request) => (
                    <div key={request.id} className="request-row">
                      <NavLink
                        to={`/profile/${request.userId}`}
                        className="request-row__identity"
                      >
                        <img
                          src={request.userAvatar || asset("avatarDefault")}
                          alt={request.userPseudo}
                          className="request-row__avatar"
                        />
                        <span className="request-row__name">{request.userPseudo}</span>
                      </NavLink>
                      {request.status === "PENDING" ? (
                        <div className="request-row__actions">
                          <button
                            type="button"
                            className="request-row__accept"
                            onClick={() => handleAcceptRequest(request.id)}
                            aria-label={t("Accepter")}
                          >
                            <Check size={14} strokeWidth={2.6} />
                          </button>
                          <button
                            type="button"
                            className="request-row__refuse"
                            onClick={() => handleRefuseRequest(request.id)}
                            aria-label={t("Refuser")}
                          >
                            <X size={14} strokeWidth={2.6} />
                          </button>
                        </div>
                      ) : request.status === "ACCEPTED" && request.carpoolRequested ? (
                        <NavLink
                          to={`/messages/${id}?carpool=${request.userId}`}
                          className="request-row__carpool"
                          aria-label={t("Discuter du covoiturage avec {{name}}", { name: request.userPseudo })}
                        >
                          <Car size={13} strokeWidth={2.4} />
                          {t("Covoiturage")}
                        </NavLink>
                      ) : (
                        <span className="request-row__status">{t("Inscrit·e")}</span>
                      )}
                    </div>
                  ))}
              </div>
            )}
          </section>
        ) : null}

        {isCreator && (
          <section className="detailactivite-page__danger">
            <button
              type="button"
              className="detailactivite-page__delete"
              onClick={() => setIsDeleteDialogOpen(true)}
            >
              <Trash2 size={15} strokeWidth={2.2} />
              {t("Supprimer l'activité")}
            </button>
          </section>
        )}

        {!isCreator && (
          <div className="detailactivite-page__join">
            {!myParticipation ? (
              hasEnded ? (
                <button type="button" className="join-button" disabled>
                  {t("Activité déjà passée")}
                </button>
              ) : activity.participantsCount >= activity.maxParticipants ? (
                <button type="button" className="join-button" disabled>
                  {t("Complet")}
                </button>
              ) : activity.audience !== "ALL" && !canJoinAudience(activity.audience, user?.gender) ? (
                <button type="button" className="join-button" disabled>
                  {t(AUDIENCE_RESERVED_LABELS[activity.audience])}
                </button>
              ) : (
                <button
                  type="button"
                  className="join-button"
                  onClick={handleJoin}
                  disabled={isJoining}
                >
                  {isJoining ? t("Envoi...") : t("Rejoindre l'activité")}
                </button>
              )
            ) : myParticipation.status === "PENDING" ? (
              <>
                <span className="join-badge join-badge--pending">{t("Demande envoyée")}</span>
                <button
                  type="button"
                  className="join-button join-button--outline"
                  onClick={handleCancelParticipation}
                >
                  {t("Annuler ma demande")}
                </button>
              </>
            ) : myParticipation.status === "ACCEPTED" ? (
              <>
                <span className="join-badge join-badge--accepted">{t("Tu participes ✓")}</span>
                <button
                  type="button"
                  className="join-button join-button--outline"
                  onClick={handleCancelParticipation}
                >
                  {t("Se désinscrire")}
                </button>
              </>
            ) : (
              <span className="join-badge join-badge--refused">{t("Demande refusée")}</span>
            )}
          </div>
        )}

        {!isCreator && myParticipation?.status === "ACCEPTED" && (
          <section className="detailactivite-page__requests">
            <h2>{t("Participants")}</h2>
            {participants.length === 0 ? (
              <p className="detailactivite-page__requests-empty">
                {t("Chargement des participants...")}
              </p>
            ) : (
              <div className="detailactivite-page__requests-list">
                {participants.map((participant) => (
                  <div key={participant.id} className="request-row">
                    <NavLink
                      to={`/profile/${participant.userId}`}
                      className="request-row__identity"
                    >
                      <img
                        src={participant.userAvatar || asset("avatarDefault")}
                        alt={participant.userPseudo}
                        className="request-row__avatar"
                      />
                      <span className="request-row__name">{participant.userPseudo}</span>
                    </NavLink>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {activity.carpoolEnabled && (
          <section className="detailactivite-page__carpool">
            <h2>🚗 {t("Covoiturage")}</h2>
            <p className="detailactivite-page__carpool-text">{t("Le créateur propose du covoiturage.")}</p>

            {!isCreator && myParticipation?.status === "ACCEPTED" && (
              <>
                <label className="carpool-toggle">
                  <input
                    type="checkbox"
                    checked={myParticipation.carpoolRequested}
                    onChange={handleToggleCarpool}
                    disabled={isTogglingCarpool}
                  />
                  <span className="carpool-toggle__text">
                    <span className="carpool-toggle__title">{t("Je souhaite covoiturer")}</span>
                  </span>
                </label>

                {myParticipation.carpoolRequested && (
                  <NavLink
                    to={`/messages/${id}?carpool=${user?.id}`}
                    className="detailactivite-page__carpool-link"
                  >
                    {t("Ouvrir la conversation")}
                  </NavLink>
                )}
              </>
            )}
          </section>
        )}

        {activity.description && (
          <p className="detailactivite-page__description">{activity.description}</p>
        )}

        {activity.routeId && <ActivityRoute routeId={activity.routeId} />}

        {canSeePhotos && (
          <section className="detailactivite-page__photos">
            <div className="detailactivite-page__photos-header">
              <h2>{t("Photos")}</h2>
              {hasEnded && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploading}
                >
                  <Plus size={14} strokeWidth={2.4} />
                  {t("Ajouter")}
                </button>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={handleUpload}
              />
            </div>

            {!hasEnded ? (
              <p className="detailactivite-page__photos-empty">
                {t("Les photos seront disponibles après l'activité.")}
              </p>
            ) : photosLoading ? (
              <p className="detailactivite-page__photos-empty">{t("Chargement...")}</p>
            ) : photos.length === 0 ? (
              <p className="detailactivite-page__photos-empty">
                {t("Aucune photo pour l'instant. Sois le premier à en ajouter !")}
              </p>
            ) : (
              <div className="detailactivite-page__photos-grid">
                {photos.map((photo) => (
                  <div key={photo.id} className="detailactivite-photo">
                    <img src={photo.url} alt={t("Photo ajoutée par {{name}}", { name: photo.authorPseudo })} />
                    {photo.uploaderId === user?.id ? (
                      <button
                        type="button"
                        className="detailactivite-photo__remove"
                        onClick={() => handleDelete(photo.id)}
                        aria-label={t("Supprimer la photo")}
                      >
                        <Trash2 size={13} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="detailactivite-photo__remove"
                        onClick={() => setReportTarget({ context: "PHOTO", targetId: photo.id })}
                        aria-label={t("Signaler la photo")}
                        title={t("Signaler la photo")}
                      >
                        <Flag size={13} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Signaler l'activité / bloquer l'organisateur (pas sur ses propres activités). */}
        {!isCreator && (
          <ModerationCard
            report={{ context: "ACTIVITY", targetId: activity.id, label: t("Signaler cette activité") }}
            block={
              activity.creatorId
                ? { userId: activity.creatorId, pseudo: activity.creatorPseudo ?? t("l'organisateur") }
                : undefined
            }
            onBlocked={() => navigate("/explorer", { replace: true })}
          />
        )}
      </div>

      <ReportDialog target={reportTarget} onClose={() => setReportTarget(null)} />

      <ConfirmDialog
        isOpen={isDeleteDialogOpen}
        title={t("Supprimer définitivement cette activité ?")}
        description={t("Cette action est irréversible. L'activité, les demandes de participation, les discussions et les photos associées seront définitivement supprimées.")}
        isSubmitting={isDeleting}
        errorMessage={deleteError}
        onConfirm={handleDeleteActivity}
        onCancel={() => {
          setIsDeleteDialogOpen(false);
          setDeleteError(null);
        }}
      />

      {activity.audience !== "ALL" && (
        <ModaleGenre
          isOpen={isGenderModalOpen}
          audience={activity.audience}
          onClose={() => setIsGenderModalOpen(false)}
          onSaved={() => {
            setIsGenderModalOpen(false);
            handleJoin();
          }}
        />
      )}
      <Celebration
        open={showCelebration}
        title={t("Demande envoyée !")}
        message={t("L'organisateur va recevoir ta demande. Tu seras prévenu dès qu'il répond.")}
        onClose={() => setShowCelebration(false)}
      />
    </div>
  );
}
