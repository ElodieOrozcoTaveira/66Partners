import { useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { isAxiosError } from "axios";
import { useAuth } from "../../../contexts/AuthContext";
import api from "../../../lib/axios";
import {
  getPushSupportState,
  subscribeToPush,
  unsubscribeFromPush,
  type PushSupportState,
} from "../../../lib/webPush";
import { useBranding } from "../../../contexts/TerritoryContext";
import "./ModaleEditProfil.scss";
import {
  GENDER_EXPLANATION,
  GENDER_LABELS,
  GENDER_UNSPECIFIED_LABEL,
  type Gender,
} from "../../../lib/audience";

import { useTranslation } from "react-i18next";
const GENDER_CHOICES: { value: Gender | null; label: string }[] = [
  { value: "FEMALE", label: GENDER_LABELS.FEMALE },
  { value: "MALE", label: GENDER_LABELS.MALE },
  { value: null, label: GENDER_UNSPECIFIED_LABEL },
];

interface ModaleEditProfilProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function ModaleEditProfil({
  isOpen,
  onClose,
}: ModaleEditProfilProps) {
  const { t } = useTranslation();
  const { user, refreshUser } = useAuth();
  const { territoryIn, territoryName } = useBranding();
  const [pseudo, setPseudo] = useState("");
  const [city, setCity] = useState("");
  const [headline, setHeadline] = useState("");
  const [gender, setGender] = useState<Gender | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pushState, setPushState] = useState<PushSupportState | "checking">("checking");
  const [isPushBusy, setIsPushBusy] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);
  const [notifyNew, setNotifyNew] = useState(true);
  const [isNotifyBusy, setIsNotifyBusy] = useState(false);
  const [notifyError, setNotifyError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    getPushSupportState().then(setPushState);
  }, [isOpen]);

  async function handleTogglePush() {
    setIsPushBusy(true);
    setPushError(null);
    try {
      if (pushState === "subscribed") {
        await unsubscribeFromPush();
      } else {
        await subscribeToPush();
      }
      setPushState(await getPushSupportState());
    } catch (err) {
      // Ne jamais laisser le toggle retomber silencieusement à "off" sans
      // explication — l'utilisateur doit savoir que l'activation a échoué.
      console.error(
        "Erreur lors de l'activation des notifications push:",
        err instanceof Error ? err.message : "Erreur inconnue",
      );
      setPushError(t("Impossible d'activer les notifications pour le moment. Réessaie plus tard."));
      setPushState(await getPushSupportState());
    } finally {
      setIsPushBusy(false);
    }
  }

  // Enregistré tout de suite, comme l'interrupteur des notifications push.
  async function handleToggleNotifyNew() {
    const next = !notifyNew;
    setIsNotifyBusy(true);
    setNotifyError(null);
    setNotifyNew(next);
    try {
      await api.patch("/api/users/me", { notifyNewActivities: next });
      await refreshUser();
    } catch {
      setNotifyNew(!next);
      setNotifyError(t("Impossible d'enregistrer ce choix pour le moment. Réessaie plus tard."));
    } finally {
      setIsNotifyBusy(false);
    }
  }

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    document.addEventListener("keydown", handleKeyDown);
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "";
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) {
      setError(null);
      setIsSubmitting(false);
      setPushError(null);
      setNotifyError(null);
      return;
    }

    setPseudo(user?.pseudo ?? "");
    setCity(user?.city ?? "");
    setHeadline(user?.headline ?? "");
    setGender(user?.gender ?? null);
    setNotifyNew(user?.notifyNewActivities ?? true);
  }, [isOpen, user]);

  if (!isOpen) return null;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);

    if (!pseudo.trim()) {
      setError(t("Le pseudo est requis."));
      return;
    }

    setIsSubmitting(true);
    try {
      await api.patch("/api/users/me", {
        pseudo: pseudo.trim(),
        city: city.trim() || null,
        headline: headline.trim() || null,
        gender,
      });
      await refreshUser();
      onClose();
    } catch (err) {
      const message =
        isAxiosError<{ message?: string }>(err) && err.response?.data?.message
          ? t(err.response.data.message)
          : t("Impossible d'enregistrer le profil pour le moment.");
      setError(message);
    } finally {
      setIsSubmitting(false);
    }
  }

  return createPortal(
    <div className="modale-editprofil-overlay" onClick={onClose}>
      <div
        className="modale-editprofil-content"
        role="dialog"
        aria-modal="true"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          className="modale-editprofil-content__close"
          onClick={onClose}
          aria-label={t("Fermer")}
        >
          <X size={20} />
        </button>

        <div className="container-modaleEditProfil">
          <h3 className="container-modaleEditProfil__h3">
            {t("Modifier mon profil")}
          </h3>

          <form
            className="container-modaleEditProfil__form"
            onSubmit={handleSubmit}
          >
            <label
              className="container-modaleEditProfil__label"
              htmlFor="edit-pseudo"
            >
              {t("Nom")}
            </label>
            <input
              id="edit-pseudo"
              type="text"
              value={pseudo}
              onChange={(event) => setPseudo(event.target.value)}
              className="container-modaleEditProfil__input"
            />

            <label
              className="container-modaleEditProfil__label"
              htmlFor="edit-city"
            >
              {t("Ville")}
            </label>
            <input
              id="edit-city"
              type="text"
              value={city}
              onChange={(event) => setCity(event.target.value)}
              className="container-modaleEditProfil__input"
              placeholder={t("Ex. une ville {{in}}", { in: territoryIn, territory: territoryName })}
            />

            <label
              className="container-modaleEditProfil__label"
              htmlFor="edit-headline"
            >
              {t("Présente-toi en quelques mots")}
            </label>
            <input
              id="edit-headline"
              type="text"
              value={headline}
              onChange={(event) => setHeadline(event.target.value)}
              className="container-modaleEditProfil__input"
              placeholder={t("Ex. Passionné de sport et de nouvelles rencontres.")}
              maxLength={200}
            />

            <fieldset className="container-modaleEditProfil__gender">
              <legend className="container-modaleEditProfil__label">{t("Genre")}</legend>
              <p className="container-modaleEditProfil__pushHint">{GENDER_EXPLANATION}</p>
              {GENDER_CHOICES.map((choice) => (
                <label key={choice.label} className="container-modaleEditProfil__genderOption">
                  <input
                    type="radio"
                    name="edit-gender"
                    checked={gender === choice.value}
                    onChange={() => setGender(choice.value)}
                  />
                  {choice.label}
                </label>
              ))}
            </fieldset>

            {error && (
              <p className="container-modaleEditProfil__error">{error}</p>
            )}

            <button
              type="submit"
              className="container-modaleEditProfil__submit"
              disabled={isSubmitting}
            >
              {isSubmitting ? t("Enregistrement...") : t("Enregistrer")}
            </button>
          </form>

          {pushState !== "checking" && pushState !== "unsupported" && (
            <div className="container-modaleEditProfil__push">
              <div className="container-modaleEditProfil__pushText">
                <span className="container-modaleEditProfil__label">
                  {t("Notifications push")}
                </span>
                <p className="container-modaleEditProfil__pushHint">
                  {pushState === "denied"
                    ? t("Bloquées dans les réglages de ton navigateur : réactive-les depuis les paramètres du site pour les recevoir.")
                    : pushState === "error"
                      ? t("Indisponibles pour le moment sur cet appareil/navigateur.")
                      : t("Reçois une alerte sur ton téléphone même quand tu n'es pas sur le site.")}
                </p>
                {pushError && (
                  <p className="container-modaleEditProfil__error">{pushError}</p>
                )}
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={pushState === "subscribed"}
                className={
                  "container-modaleEditProfil__pushToggle" +
                  (pushState === "subscribed" ? " container-modaleEditProfil__pushToggle--on" : "")
                }
                onClick={handleTogglePush}
                disabled={isPushBusy || pushState === "denied" || pushState === "error"}
              >
                <span className="container-modaleEditProfil__pushToggleKnob" />
              </button>
            </div>
          )}

          <div className="container-modaleEditProfil__push">
            <div className="container-modaleEditProfil__pushText">
              <span className="container-modaleEditProfil__label">{t("Nouvelles activités")}</span>
              <p className="container-modaleEditProfil__pushHint">
                {t("Sois prévenu quand une sortie de tes sports est proposée {{in}}, près de chez toi.", { in: territoryIn, territory: territoryName })}
              </p>
              {notifyError && <p className="container-modaleEditProfil__error">{notifyError}</p>}
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={notifyNew}
              aria-label={t("Être prévenu des nouvelles activités")}
              className={
                "container-modaleEditProfil__pushToggle" +
                (notifyNew ? " container-modaleEditProfil__pushToggle--on" : "")
              }
              onClick={() => void handleToggleNotifyNew()}
              disabled={isNotifyBusy}
            >
              <span className="container-modaleEditProfil__pushToggleKnob" />
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
