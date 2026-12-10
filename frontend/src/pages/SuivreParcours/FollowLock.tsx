import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Lock, Volume2, VolumeX } from "lucide-react";

/** Durée d'appui pour déverrouiller (ms). */
const UNLOCK_HOLD_MS = 2000;

export interface FollowLockProps {
  icon: ReactNode;
  title: string;
  detail?: string;
  alert?: boolean;
  stats: { label: string; value: string }[];
  paused: boolean;
  voiceOn: boolean;
  onUnlock: () => void;
}

/**
 * Écran verrouillé pendant le suivi : fond noir (économise la batterie sur les
 * écrans OLED), touches ignorées pour ne rien déclencher dans la poche, la
 * position, l'enregistrement et la voix continuent. Appui long pour sortir.
 */
export default function FollowLock({ icon, title, detail, alert, stats, paused, voiceOn, onUnlock }: FollowLockProps) {
  const { t } = useTranslation();
  const [holding, setHolding] = useState(false);
  const timerRef = useRef<number | null>(null);

  const stopHold = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    setHolding(false);
  };

  const startHold = () => {
    if (timerRef.current !== null) return;
    setHolding(true);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setHolding(false);
      navigator.vibrate?.(60);
      onUnlock();
    }, UNLOCK_HOLD_MS);
  };

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  return (
    <div
      className={`follow-lock${alert ? " follow-lock--alert" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={t("Écran verrouillé")}
      onContextMenu={(event) => event.preventDefault()}
    >
      <p className="follow-lock__status">
        <Lock size={14} />
        {t("Écran verrouillé")}
        {paused && <span> · {t("En pause")}</span>}
      </p>

      <div className="follow-lock__instruction" role="status" aria-live="polite">
        <span className="follow-lock__icon">{icon}</span>
        <strong>{title}</strong>
        {detail && <small>{detail}</small>}
      </div>

      <dl className="follow-lock__stats">
        {stats.map((stat) => (
          <div key={stat.label}>
            <dt>{stat.label}</dt>
            <dd>{stat.value}</dd>
          </div>
        ))}
      </dl>

      <p className="follow-lock__voice">
        {voiceOn ? <Volume2 size={14} /> : <VolumeX size={14} />}
        {voiceOn ? t("Indications vocales activées") : t("Indications vocales coupées")}
      </p>

      <button
        type="button"
        className={`follow-lock__hold${holding ? " follow-lock__hold--holding" : ""}`}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture?.(event.pointerId);
          startHold();
        }}
        onPointerUp={stopHold}
        onPointerCancel={stopHold}
        onLostPointerCapture={stopHold}
        onKeyDown={(event) => {
          if ((event.key === " " || event.key === "Enter") && !event.repeat) {
            event.preventDefault();
            startHold();
          }
        }}
        onKeyUp={(event) => {
          if (event.key === " " || event.key === "Enter") stopHold();
        }}
      >
        <span className="follow-lock__fill" aria-hidden="true" />
        <span className="follow-lock__label">{t("Maintiens appuyé pour déverrouiller")}</span>
      </button>
    </div>
  );
}
