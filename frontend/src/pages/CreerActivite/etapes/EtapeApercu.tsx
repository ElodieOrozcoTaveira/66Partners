import { useTranslation } from "react-i18next";
import { Calendar, Car, MapPin, Route as RouteIcon, ShieldCheck, Signal, Users } from "lucide-react";
import { getIconColor, getSportVisual } from "../../../lib/sportVisuals";
import { getSportPhoto } from "../../../lib/sportPhotos";
import { LEVEL_LABELS } from "../../../lib/activityLabels";
import { formatDayMonth, formatTime, formatWeekdayLong } from "../../../lib/dateFormat";
import type { CreerActiviteForm } from "../CreerActivite";
import { AUDIENCE_LABELS } from "../../../lib/audience";
import { formatKm } from "../../../lib/routes";

interface EtapeApercuProps {
  form: CreerActiviteForm;
  sportName: string;
}

export default function EtapeApercu({ form, sportName }: EtapeApercuProps) {
  const { t } = useTranslation();
  const { icon: Icon, color } = getSportVisual(sportName);
  const startDate = form.date && form.time ? new Date(`${form.date}T${form.time}`) : null;

  return (
    <div className="apercu-card">
      <div className="apercu-card__photo-wrap">
        <img
          src={getSportPhoto(sportName)}
          alt={t(sportName)}
          className="apercu-card__photo"
          loading="lazy"
        />
        <span className="apercu-card__badge" style={{ backgroundColor: color }}>
          <Icon size={18} color={getIconColor(color)} />
        </span>
      </div>

      <div className="apercu-card__body">
        <h2 className="apercu-card__title">{form.title || t("Titre de l'activité")}</h2>

        <ul className="apercu-card__list">
          <li>
            <Calendar size={15} />
            {startDate
              ? t("{{day}} à {{time}}", { day: `${formatWeekdayLong(startDate)} ${formatDayMonth(startDate)}`, time: formatTime(startDate) })
              : t("Date à définir")}
          </li>
          <li>
            <MapPin size={15} />
            {form.city || t("Ville à définir")}
          </li>
          {form.route && (
            <li>
              <RouteIcon size={15} />
              {form.route.name} · {formatKm(form.route.distanceM)}
            </li>
          )}
          <li>
            <Signal size={15} />
            {t("Niveau {{level}}", { level: t(LEVEL_LABELS[form.levelRequired]) })}
          </li>
          <li>
            <Users size={15} />
            {t("{{count}} participants max", { count: form.maxParticipants })}
          </li>
          {form.audience !== "ALL" && (
            <li>
              <ShieldCheck size={15} />
              {t(AUDIENCE_LABELS[form.audience])}
            </li>
          )}
          {form.carpoolEnabled && (
            <li>
              <Car size={15} />
              {t("Covoiturage proposé")}
            </li>
          )}
        </ul>

        {form.description && <p className="apercu-card__description">{form.description}</p>}
      </div>
    </div>
  );
}
