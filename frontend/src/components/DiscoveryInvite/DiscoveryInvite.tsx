import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { isAxiosError } from "axios";
import { MailCheck, MapPin, ShieldCheck, Users, X } from "lucide-react";
import api from "../../lib/axios";
import { useAuth } from "../../contexts/AuthContext";
import { toast } from "../../lib/toast";
import "./DiscoveryInvite.scss";
import { useTranslation } from "react-i18next";

interface DiscoveryInviteProps {
  /** Onglet Sportifs déjà affiché : pas d'invitation. */
  hidden: boolean;
  onAccept: () => void;
}

/**
 * Invitation à apparaître sur la carte « Sportifs autour de toi », proposée à
 * chaque arrivée sur l'Explorer aux membres qui n'y sont pas encore. Le
 * consentement lui-même reste dans l'onglet Sportifs (choix du secteur).
 */
export default function DiscoveryInvite({ hidden, onAccept }: DiscoveryInviteProps) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const userId = user?.id ?? null;
  // L'API refuse la carte tant que l'email n'est pas confirmé : dans ce cas,
  // l'invitation propose d'abord de renvoyer le lien de confirmation.
  const needsEmail = user?.emailVerified === false;
  const [isOpen, setIsOpen] = useState(false);
  const [sending, setSending] = useState(false);
  // Une seule fois par arrivée sur l'Explorer (pas à chaque changement d'onglet).
  const offered = useRef(false);

  useEffect(() => {
    if (!userId || hidden || offered.current) return;
    let cancelled = false;
    let timer: number | undefined;
    api
      .get<{ visibility: unknown | null }>("/api/discovery/me")
      .then((res) => {
        if (cancelled) return;
        offered.current = true;
        if (res.data.visibility) return;
        // Laisse l'Explorer s'afficher avant d'ouvrir l'invitation.
        timer = window.setTimeout(() => setIsOpen(true), 700);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [userId, hidden]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [isOpen]);

  async function resend() {
    setSending(true);
    try {
      const { data } = await api.post<{ message: string }>("/api/auth/resend-verification");
      toast.success(t(data.message));
      setIsOpen(false);
    } catch (err) {
      toast.error(
        isAxiosError<{ message?: string }>(err) && err.response?.data?.message
          ? t(err.response.data.message)
          : t("Impossible d'envoyer l'email pour le moment."),
      );
    } finally {
      setSending(false);
    }
  }

  if (!isOpen || hidden) return null;
  const close = () => setIsOpen(false);

  return createPortal(
    <div className="discovery-invite-overlay" onClick={close}>
      <div
        className="discovery-invite"
        role="dialog"
        aria-modal="true"
        aria-labelledby="discovery-invite-title"
        onClick={(event) => event.stopPropagation()}
      >
        <button type="button" className="discovery-invite__close" onClick={close} aria-label={t("Fermer")}>
          <X size={20} />
        </button>
        <span className="discovery-invite__icon">
          <Users size={26} />
        </span>
        <h2 id="discovery-invite-title" className="discovery-invite__title">
          {t("Apparais sur la carte des sportifs")}
        </h2>
        <p className="discovery-invite__text">
          {t("Les membres près de chez toi pourront te trouver pour faire du sport ensemble, et tu verras qui pratique autour de toi.")}
        </p>
        <ul className="discovery-invite__rules">
          <li>
            <MapPin size={16} /> {t("Seulement ton secteur, jamais ton adresse")}
          </li>
          <li>
            <ShieldCheck size={16} /> {t("Visible uniquement par les membres qui sont aussi sur la carte")}
          </li>
          <li>
            <ShieldCheck size={16} /> {t("Tu peux te retirer à tout moment")}
          </li>
        </ul>
        {needsEmail && (
          <p className="discovery-invite__email">
            <MailCheck size={18} />
            <span>
              {t("Confirme d'abord ton adresse email : clique sur le lien envoyé à")}{" "}
              <strong>{user?.email}</strong>{t(", puis reviens ici.")}
            </span>
          </p>
        )}
        <div className="discovery-invite__actions">
          {needsEmail ? (
            <button type="button" className="btn btn--primary" onClick={() => void resend()} disabled={sending}>
              {sending ? t("Envoi…") : t("Renvoyer le lien de confirmation")}
            </button>
          ) : (
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                close();
                onAccept();
              }}
            >
              {t("Apparaître sur la carte")}
            </button>
          )}
          <button type="button" className="btn btn--light" onClick={close}>
            {t("Plus tard")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
