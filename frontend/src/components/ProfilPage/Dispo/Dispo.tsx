import { useCallback, useEffect, useState } from "react";
import { CalendarClock, Moon, Pencil, Plus, Sun, Sunrise, Sunset, type LucideIcon } from "lucide-react";
import api from "../../../lib/axios";
import { WEEKDAYS, weekdayLabel, type Weekday } from "../../../lib/weekdayLabels";
import GererDisponibilitesModal, {
  type AvailabilitySlot,
} from "../GererDisponibilitesModal/GererDisponibilitesModal";
import { useTranslation } from "react-i18next";
import "./Dispo.scss";

interface DispoProps {
  userId: string | null;
  isOwnProfile?: boolean;
}

interface AvailabilitiesResponse {
  success: boolean;
  availabilities: AvailabilitySlot[];
}

interface Period {
  key: "morning" | "noon" | "afternoon" | "evening";
  label: string;
  icon: LucideIcon;
}

/** Moment de la journée d'après l'heure de début du créneau. */
function periodOf(startTime: string): Period {
  const hour = Number(startTime.split(":")[0]);
  if (hour < 12) return { key: "morning", label: "Matin", icon: Sunrise };
  if (hour < 14) return { key: "noon", label: "Midi", icon: Sun };
  if (hour < 18) return { key: "afternoon", label: "Après-midi", icon: Sunset };
  return { key: "evening", label: "Soir", icon: Moon };
}

const PERIODS: Period[] = [
  { key: "morning", label: "Matin", icon: Sunrise },
  { key: "noon", label: "Midi", icon: Sun },
  { key: "afternoon", label: "Après-midi", icon: Sunset },
  { key: "evening", label: "Soir", icon: Moon },
];

function formatTime(time: string): string {
  const [hours, minutes] = time.split(":");
  return minutes === "00" ? `${Number(hours)}h` : `${Number(hours)}h${minutes}`;
}

export default function Dispo({ userId, isOwnProfile = true }: DispoProps) {
  const { t } = useTranslation();
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const fetchSlots = useCallback(async () => {
    if (!userId) return;
    try {
      const url = isOwnProfile
        ? "/api/users/me/availabilities"
        : `/api/users/${userId}/availabilities`;
      const res = await api.get<AvailabilitiesResponse>(url);
      setSlots(res.data.availabilities);
    } catch (err) {
      console.error(
        "Dispo: failed to fetch availabilities",
        err instanceof Error ? err.message : "Erreur inconnue",
      );
      setSlots([]);
    } finally {
      setIsLoading(false);
    }
  }, [userId, isOwnProfile]);

  useEffect(() => {
    setIsLoading(true);
    fetchSlots();
  }, [fetchSlots]);

  if (!userId) return null;

  const byDay = WEEKDAYS.map((weekday) => ({
    weekday,
    slots: slots
      .filter((slot) => slot.weekday === weekday)
      .sort((a, b) => a.startTime.localeCompare(b.startTime)),
  }));
  const activeDays = byDay.filter((day) => day.slots.length > 0);
  // Lundi = 0 … dimanche = 6 (getDay renvoie 0 pour dimanche).
  const todayIndex = (new Date().getDay() + 6) % 7;

  return (
    <section className="container-dispo" aria-labelledby="dispo-titre">
      <div className="container-dispo__header">
        <div className="container-dispo__heading">
          <span className="container-dispo__icon" aria-hidden="true">
            <CalendarClock size={19} strokeWidth={2.2} />
          </span>
          <div>
            <h2 id="dispo-titre" className="container-dispo__h2">
              {t("Disponibilités")}
            </h2>
            {!isLoading && slots.length > 0 && (
              <p className="container-dispo__count">
                {(slots.length > 1 ? t("{{count}} créneaux", { count: slots.length }) : t("{{count}} créneau", { count: slots.length }))} ·{" "}
                {(activeDays.length > 1 ? t("{{count}} jours par semaine", { count: activeDays.length }) : t("{{count}} jour par semaine", { count: activeDays.length }))}
              </p>
            )}
          </div>
        </div>
        {isOwnProfile && slots.length > 0 && (
          <button type="button" className="container-dispo__manage" onClick={() => setIsModalOpen(true)}>
            <Pencil size={14} strokeWidth={2.4} />
            {t("Gérer")}
          </button>
        )}
      </div>

      {isLoading ? (
        <p className="container-dispo__empty">{t("Chargement...")}</p>
      ) : slots.length === 0 ? (
        <div className="container-dispo__empty">
          <p>
            {isOwnProfile
              ? t("Indique quand tu es disponible : les autres sportifs sauront quand te proposer une sortie.")
              : t("Aucune disponibilité renseignée pour l'instant.")}
          </p>
          {isOwnProfile && (
            <button type="button" className="container-dispo__add" onClick={() => setIsModalOpen(true)}>
              <Plus size={16} strokeWidth={2.6} />
              {t("Ajouter mes disponibilités")}
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Grille de la semaine : un coup d'œil suffit pour voir quand la
              personne est libre ; la colonne du jour est mise en avant. */}
          <div className="dispo-grid" role="table" aria-label={t("Disponibilités de la semaine")}>
            <div className="dispo-grid__row" role="row">
              <span className="dispo-grid__corner" aria-hidden="true" />
              {WEEKDAYS.map((weekday, index) => (
                <span
                  key={weekday}
                  role="columnheader"
                  aria-label={weekdayLabel(weekday)}
                  className={`dispo-grid__day${index === todayIndex ? " is-today" : ""}`}
                >
                  <span className="dispo-grid__letter">{weekdayLabel(weekday).charAt(0)}</span>
                  <span className="dispo-grid__short">{weekdayLabel(weekday).slice(0, 3)}</span>
                </span>
              ))}
            </div>
            {PERIODS.map((period) => {
              const Icon = period.icon;
              return (
                <div key={period.key} className="dispo-grid__row" role="row">
                  <span className="dispo-grid__period" role="rowheader">
                    <Icon size={14} strokeWidth={2.4} aria-hidden="true" />
                    <span>{t(period.label)}</span>
                  </span>
                  {byDay.map(({ weekday, slots: daySlots }, index) => {
                    const on = daySlots.some((slot) => periodOf(slot.startTime).key === period.key);
                    return (
                      <span
                        key={weekday}
                        role="cell"
                        aria-label={`${weekdayLabel(weekday)}, ${t(period.label).toLowerCase()} : ${on ? t("disponible") : t("non")}`}
                        className={`dispo-grid__cell dispo-grid__cell--${period.key}${on ? " is-on" : ""}${index === todayIndex ? " is-today" : ""}`}
                      />
                    );
                  })}
                </div>
              );
            })}
          </div>

          <ul className="dispo-hours">
            {activeDays.map(({ weekday, slots: daySlots }) => (
              <li key={weekday}>
                <strong>{weekdayLabel(weekday as Weekday)}</strong>
                <span>
                  {daySlots.map((slot) => `${formatTime(slot.startTime)} – ${formatTime(slot.endTime)}`).join("  ·  ")}
                </span>
              </li>
            ))}
          </ul>

          {isOwnProfile && (
            <button
              type="button"
              className="container-dispo__add container-dispo__add--ghost"
              onClick={() => setIsModalOpen(true)}
            >
              <Plus size={16} strokeWidth={2.6} />
              {t("Ajouter un créneau")}
            </button>
          )}
        </>
      )}

      {isOwnProfile && (
        <GererDisponibilitesModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          slots={slots}
          onChange={fetchSlots}
        />
      )}
    </section>
  );
}
