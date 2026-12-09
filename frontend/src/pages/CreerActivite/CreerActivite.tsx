import { useEffect, useMemo, useState } from "react";
import Celebration from "../../components/Celebration/Celebration";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { isAxiosError } from "axios";
import api from "../../lib/axios";
import { useTerritory } from "../../contexts/TerritoryContext";
import { useAuth } from "../../contexts/AuthContext";
import EmailVerifyNotice from "../../components/EmailVerifyNotice/EmailVerifyNotice";
import type { ActivityLevel } from "../../lib/activityLabels";
import EtapeInfos from "./etapes/EtapeInfos";
import EtapeLieuDate from "./etapes/EtapeLieuDate";
import EtapeDetails from "./etapes/EtapeDetails";
import EtapeApercu from "./etapes/EtapeApercu";
import EtapeSucces from "./etapes/EtapeSucces";
import "./CreerActivite.scss";
import { useTranslation } from "react-i18next";
import ModaleGenre from "../../components/ModaleGenre/ModaleGenre";
import { AUDIENCE_LABELS, type ActivityAudience } from "../../lib/audience";
import { fetchRoute, toRouteSummary, type RouteSummary } from "../../lib/routes";

export interface Sport {
  id: string;
  name: string;
}

export interface CreerActiviteForm {
  sportId: string;
  title: string;
  description: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
  date: string;
  time: string;
  levelRequired: ActivityLevel;
  maxParticipants: number;
  carpoolEnabled: boolean;
  audience: ActivityAudience;
  /** Parcours prévu (facultatif). */
  route: RouteSummary | null;
}

const INITIAL_FORM: CreerActiviteForm = {
  sportId: "",
  title: "",
  description: "",
  city: "",
  latitude: null,
  longitude: null,
  date: "",
  time: "",
  levelRequired: "INTERMEDIATE",
  maxParticipants: 8,
  carpoolEnabled: false,
  audience: "ALL",
  route: null,
};

const STEP_META = [
  { title: "Infos principales", subtitle: "De quel type d'activité s'agit-il ?" },
  { title: "Lieu & date", subtitle: "Où et quand aura lieu l'activité ?" },
  { title: "Détails", subtitle: "Ajoutez le niveau, le nombre de participants" },
  { title: "Aperçu", subtitle: "Vérifie avant de publier ton activité" },
] as const;

const TOTAL_STEPS = STEP_META.length;

export default function CreerActivite() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { activeTerritory } = useTerritory();
  const [step, setStep] = useState(1);
  const [isSuccess, setIsSuccess] = useState(false);
  const [searchParams] = useSearchParams();
  const presetSportId = searchParams.get("sport");
  const presetRouteId = searchParams.get("parcours");
  const [form, setForm] = useState<CreerActiviteForm>(INITIAL_FORM);
  const [sports, setSports] = useState<Sport[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isGenderModalOpen, setIsGenderModalOpen] = useState(false);

  useEffect(() => {
    api
      .get<{ success: boolean; sports: Sport[] }>("/api/sports")
      .then((res) => {
        setSports(res.data.sports);
        // Depuis un profil : sport prérempli, s'il existe bien.
        if (presetSportId && res.data.sports.some((sport) => sport.id === presetSportId)) {
          setForm((prev) => (prev.sportId ? prev : { ...prev, sportId: presetSportId }));
        }
      })
      .catch(() => setSports([]));
  }, [presetSportId]);

  // Depuis une fiche parcours : parcours, sport, ville et point de départ préremplis.
  useEffect(() => {
    if (!presetRouteId) return;
    let cancelled = false;
    fetchRoute(presetRouteId)
      .then((detail) => {
        if (cancelled) return;
        const route = toRouteSummary(detail);
        const [longitude, latitude] = route.start;
        const sportId = route.sports.find((sport) => !sport.derived)?.id ?? route.sports[0]?.id ?? "";
        setForm((prev) => ({
          ...prev,
          route,
          sportId: prev.sportId || sportId,
          city: prev.city || route.startCity || "",
          latitude: prev.city ? prev.latitude : latitude,
          longitude: prev.city ? prev.longitude : longitude,
        }));
      })
      .catch(() => {
        /* parcours introuvable ou privé : formulaire vierge */
      });
    return () => {
      cancelled = true;
    };
  }, [presetRouteId]);

  function updateForm(patch: Partial<CreerActiviteForm>) {
    setForm((prev) => ({ ...prev, ...patch }));
  }

  const canGoNext = useMemo(() => {
    switch (step) {
      case 1:
        return form.sportId !== "" && form.title.trim().length > 0;
      case 2:
        return form.city.trim().length > 0 && form.date !== "" && form.time !== "";
      case 3:
        return form.maxParticipants > 1;
      default:
        return true;
    }
  }, [step, form]);

  function handleBack() {
    if (step === 1) {
      navigate(-1);
      return;
    }
    setStep((prev) => prev - 1);
  }

  function handleNext() {
    if (!canGoNext) return;
    setStep((prev) => Math.min(prev + 1, TOTAL_STEPS));
  }

  // Célébration à la publication (comme l'app mobile).
  const [showCelebration, setShowCelebration] = useState(true);

  async function handlePublish() {
    setSubmitError(null);
    setIsSubmitting(true);
    try {
      const startDate = new Date(`${form.date}T${form.time}`);

      await api.post("/api/activities", {
        sportId: form.sportId,
        title: form.title.trim(),
        description: form.description.trim() || undefined,
        city: form.city.trim(),
        latitude: form.latitude ?? undefined,
        longitude: form.longitude ?? undefined,
        startDate: startDate.toISOString(),
        levelRequired: form.levelRequired,
        maxParticipants: form.maxParticipants,
        carpoolEnabled: form.carpoolEnabled,
        audience: form.audience,
        routeId: form.route?.id,
        // Absent si aucun territoire actif n'est encore chargé : le backend
        // retombe alors sur le territoire par défaut du créateur (comportement
        // 66 actuel inchangé). L'appartenance est de toute façon toujours
        // revérifiée côté serveur, jamais fait confiance au frontend.
        territoryId: activeTerritory?.id,
      });
      setIsSuccess(true);
    } catch (error) {
      const code = isAxiosError<{ code?: string }>(error) ? error.response?.data?.code : undefined;
      if (code === "GENDER_REQUIRED") {
        // Activité réservée et genre pas encore renseigné : on le demande,
        // puis on republie.
        setIsGenderModalOpen(true);
        return;
      }
      if (code === "AUDIENCE_RESTRICTED" && form.audience !== "ALL") {
        setSubmitError(
          t("Pour organiser une activité « {{audience}} », ton profil doit l'indiquer (Modifier mon profil).", {
            audience: t(AUDIENCE_LABELS[form.audience]).toLowerCase(),
          })
        );
        return;
      }
      const message =
        isAxiosError<{ message?: string }>(error) && error.response?.data?.message
          ? t(error.response.data.message)
          : t("Impossible de publier l'activité pour le moment.");
      setSubmitError(message);
    } finally {
      setIsSubmitting(false);
    }
  }

  const selectedSport = sports.find((sport) => sport.id === form.sportId) ?? null;

  if (isSuccess) {
    return (
      <>
        <EtapeSucces title={form.title} />
        <Celebration
          open={showCelebration}
          title={t("Activité publiée !")}
          message={t("Les sportifs de ton territoire peuvent maintenant la voir et te rejoindre.")}
          onClose={() => setShowCelebration(false)}
        />
      </>
    );
  }

  const meta = STEP_META[step - 1];

  // Organiser une sortie demande une adresse email confirmée (contrôlé aussi
  // côté serveur) : on le dit avant le formulaire, pas au dernier clic.
  if (user?.emailVerified === false) {
    return (
      <div className="creer-activite">
        <header className="creer-activite__header">
          <button type="button" className="creer-activite__back" onClick={() => navigate(-1)} aria-label={t("Retour")}>
            <ArrowLeft size={20} />
          </button>
        </header>
        <EmailVerifyNotice variant="gate" />
      </div>
    );
  }

  return (
    <div className="creer-activite">
      <header className="creer-activite__header">
        <button
          type="button"
          className="creer-activite__back"
          onClick={handleBack}
          aria-label={t("Retour")}
        >
          <ArrowLeft size={20} />
        </button>
        <div className="creer-activite__progress">
          <div
            className="creer-activite__progress-fill"
            style={{ width: `${(step / TOTAL_STEPS) * 100}%` }}
          />
        </div>
        <span className="creer-activite__step-count">
          {step}/{TOTAL_STEPS}
        </span>
      </header>

      <div className="creer-activite__intro">
        <h1 className="creer-activite__title">{t(meta.title)}</h1>
        <p className="creer-activite__subtitle">{t(meta.subtitle)}</p>
      </div>

      <div className="creer-activite__content">
        {step === 1 && (
          <EtapeInfos form={form} sports={sports} onChange={updateForm} />
        )}
        {step === 2 && <EtapeLieuDate form={form} onChange={updateForm} />}
        {step === 3 && <EtapeDetails form={form} onChange={updateForm} />}
        {step === 4 && (
          <EtapeApercu form={form} sportName={selectedSport?.name ?? "Sport"} />
        )}

        {submitError && <p className="creer-activite__error">{submitError}</p>}
      </div>

      <footer className="creer-activite__footer">
        {step > 1 && (
          <button
            type="button"
            className="creer-activite__btn creer-activite__btn--ghost"
            onClick={handleBack}
          >
            {t("Retour")}
          </button>
        )}
        {step < TOTAL_STEPS ? (
          <button
            type="button"
            className="creer-activite__btn creer-activite__btn--primary"
            onClick={handleNext}
            disabled={!canGoNext}
          >
            {t("Suivant")}
          </button>
        ) : (
          <button
            type="button"
            className="creer-activite__btn creer-activite__btn--primary"
            onClick={handlePublish}
            disabled={isSubmitting}
          >
            {isSubmitting ? t("Publication...") : t("Publier l'activité")}
          </button>
        )}
      </footer>

      {form.audience !== "ALL" && (
        <ModaleGenre
          isOpen={isGenderModalOpen}
          audience={form.audience}
          onClose={() => setIsGenderModalOpen(false)}
          onSaved={() => {
            setIsGenderModalOpen(false);
            handlePublish();
          }}
        />
      )}
    </div>
  );
}
