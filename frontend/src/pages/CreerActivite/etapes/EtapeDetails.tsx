import { useTranslation } from "react-i18next";
import { Minus, Plus } from "lucide-react";
import { LEVEL_LABELS, LEVEL_OPTIONS } from "../../../lib/activityLabels";
import type { CreerActiviteForm } from "../CreerActivite";
import { AUDIENCE_LABELS, AUDIENCE_OPTIONS } from "../../../lib/audience";

interface EtapeDetailsProps {
  form: CreerActiviteForm;
  onChange: (patch: Partial<CreerActiviteForm>) => void;
}

const MIN_PARTICIPANTS = 2;
const MAX_PARTICIPANTS = 100;

export default function EtapeDetails({ form, onChange }: EtapeDetailsProps) {
  const { t } = useTranslation();
  function adjustParticipants(delta: number) {
    const next = Math.min(
      MAX_PARTICIPANTS,
      Math.max(MIN_PARTICIPANTS, form.maxParticipants + delta),
    );
    onChange({ maxParticipants: next });
  }

  return (
    <div className="etape-fields">
      <div className="etape-field">
        <span className="etape-label">{t("Niveau")}</span>
        <div className="niveau-select">
          {LEVEL_OPTIONS.map((level) => (
            <button
              key={level}
              type="button"
              className={`niveau-select__option${form.levelRequired === level ? " niveau-select__option--active" : ""}`}
              onClick={() => onChange({ levelRequired: level })}
            >
              {t(LEVEL_LABELS[level])}
            </button>
          ))}
        </div>
      </div>

      <div className="etape-field">
        <span className="etape-label">{t("Nombre de participants (max)")}</span>
        <div className="participants-stepper">
          <button
            type="button"
            className="participants-stepper__btn"
            onClick={() => adjustParticipants(-1)}
            disabled={form.maxParticipants <= MIN_PARTICIPANTS}
            aria-label={t("Diminuer le nombre de participants")}
          >
            <Minus size={16} />
          </button>
          <span className="participants-stepper__value">{form.maxParticipants}</span>
          <button
            type="button"
            className="participants-stepper__btn"
            onClick={() => adjustParticipants(1)}
            disabled={form.maxParticipants >= MAX_PARTICIPANTS}
            aria-label={t("Augmenter le nombre de participants")}
          >
            <Plus size={16} />
          </button>
        </div>
      </div>

      <div className="etape-field">
        <span className="etape-label">{t("Qui peut participer ?")}</span>
        <div className="niveau-select" role="radiogroup">
          {AUDIENCE_OPTIONS.map((audience) => (
            <button
              key={audience}
              type="button"
              role="radio"
              aria-checked={form.audience === audience}
              className={`niveau-select__option${form.audience === audience ? " niveau-select__option--active" : ""}`}
              onClick={() => onChange({ audience })}
            >
              {t(AUDIENCE_LABELS[audience])}
            </button>
          ))}
        </div>
        <p className="etape-hint">
          {form.audience === "ALL"
            ? t("Tout le monde peut demander à participer.")
            : t("Seules les personnes ayant indiqué ce genre dans leur profil pourront demander à participer. Tu acceptes ensuite chaque demande.")}
        </p>
      </div>

      <div className="etape-field">
        <label className="carpool-toggle">
          <input
            type="checkbox"
            checked={form.carpoolEnabled}
            onChange={(event) => onChange({ carpoolEnabled: event.target.checked })}
          />
          <span className="carpool-toggle__text">
            <span className="carpool-toggle__title">🚗 {t("Proposer du covoiturage")}</span>
            <span className="carpool-toggle__hint">
              {t("Permettre aux participants de te contacter pour organiser un covoiturage.")}
            </span>
          </span>
        </label>
      </div>
    </div>
  );
}
