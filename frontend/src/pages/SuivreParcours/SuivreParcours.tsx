import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NavLink, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  Crosshair,
  Download,
  ExternalLink,
  Flag,
  Lock,
  Navigation,
  Pause,
  Play,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import i18n from "../../i18n";
import { STRAVA_ENABLED } from "../../lib/features";
import { getSportVisual } from "../../lib/sportVisuals";
import { fetchRoute, formatDuration, formatKm, instructionText, type LngLat, type RouteDetail } from "../../lib/routes";
import {
  clearRecording,
  cumulativeDistances,
  distanceM,
  loadRecording,
  locateOnTrack,
  nextInstruction,
  recordedDistanceM,
  recordedDurationS,
  recordingGpx,
  saveRecording,
  type RecordedPoint,
  type StoredRecording,
  type TrackPosition,
} from "../../lib/routeFollow";
import {
  fetchStravaStatus,
  startStravaConnect,
  stravaErrorMessage,
  uploadRecording,
  type RecordingUploadResult,
} from "../../api/strava";
import FollowLock from "./FollowLock";
import "./SuivreParcours.scss";

const FollowMap = lazy(() => import("../../components/FollowMap/FollowMap"));

/** Précision GPS minimale (m) pour enregistrer un point ou juger de l'écart au tracé. */
const RECORD_ACCURACY_M = 35;
/** Nouveau point si on a bougé d'au moins 5 m, ou toutes les 15 s. */
const RECORD_MIN_MOVE_M = 5;
const RECORD_MAX_INTERVAL_S = 15;
/** Hors du parcours au-delà de 40 m (deux positions de suite), de retour sous 25 m. */
const OFF_ROUTE_M = 40;
const BACK_ON_ROUTE_M = 25;
const ANNOUNCE_FAR_M = 120;
const ANNOUNCE_NEAR_M = 25;
const VOICE_KEY = "66partners-follow-voice";
const SPEECH_LANG: Record<string, string> = { fr: "fr-FR", es: "es-ES", en: "en-GB" };

type Phase = "ready" | "active" | "finished";

function speak(text: string) {
  if (!("speechSynthesis" in window)) return;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = SPEECH_LANG[i18n.language] ?? "fr-FR";
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
}

const roundedMeters = (meters: number) => `${Math.max(10, Math.round(meters / 10) * 10)} m`;

/** « Suivre ce parcours » : position sur le tracé, indications, enregistrement de la sortie. */
export default function SuivreParcours() {
  const { t } = useTranslation();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [route, setRoute] = useState<RouteDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("ready");
  const [recording, setRecording] = useState<StoredRecording | null>(null);
  const [position, setPosition] = useState<LngLat | null>(null);
  const [track, setTrack] = useState<TrackPosition | null>(null);
  const [offRoute, setOffRoute] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [follow, setFollow] = useState(true);
  const [voiceOn, setVoiceOn] = useState(() => localStorage.getItem(VOICE_KEY) !== "off");
  const [now, setNow] = useState(() => Date.now());
  const [arrived, setArrived] = useState(false);
  const [locked, setLocked] = useState(false);

  const recordingRef = useRef<StoredRecording | null>(null);
  const alongRef = useRef<number | null>(null);
  const offRouteCountRef = useRef(0);
  const offRouteRef = useRef(false);
  const announcedRef = useRef(new Set<string>());
  const watchRef = useRef<number | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const voiceRef = useRef(voiceOn);
  voiceRef.current = voiceOn;

  const say = useCallback((text: string) => {
    if (voiceRef.current) speak(text);
  }, []);

  useEffect(() => {
    if (!id) return;
    fetchRoute(id)
      .then(setRoute)
      .catch(() => setLoadError(t("Impossible de charger le parcours.")));
    const stored = loadRecording(id);
    if (stored && stored.segments.some((segment) => segment.length > 0)) {
      recordingRef.current = stored;
      setRecording(stored);
    }
  }, [id, t]);

  const cumulative = useMemo(() => (route ? cumulativeDistances(route.coordinates) : []), [route]);
  const totalM = cumulative[cumulative.length - 1] ?? 0;

  /* ---------- Écran allumé ---------- */
  const requestWakeLock = useCallback(async () => {
    try {
      if ("wakeLock" in navigator && document.visibilityState === "visible") {
        wakeLockRef.current = await navigator.wakeLock.request("screen");
      }
    } catch {
      /* refusé (batterie faible…) : le suivi continue */
    }
  }, []);

  useEffect(() => {
    if (phase !== "active") return;
    void requestWakeLock();
    const onVisible = () => {
      if (document.visibilityState === "visible") void requestWakeLock();
    };
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
      void wakeLockRef.current?.release().catch(() => undefined);
      wakeLockRef.current = null;
    };
  }, [phase, requestWakeLock]);

  /* ---------- Position ---------- */
  const onPosition = useCallback(
    (geo: GeolocationPosition) => {
      if (!route) return;
      setGeoError(null);
      const point: LngLat = [geo.coords.longitude, geo.coords.latitude];
      const accuracy = geo.coords.accuracy;
      setPosition(point);

      const located = locateOnTrack(point, route.coordinates, cumulative, alongRef.current);
      if (accuracy <= 50) alongRef.current = located.alongM;
      setTrack(located);

      // Enregistrement de la sortie.
      const current = recordingRef.current;
      if (current && !current.paused && accuracy <= RECORD_ACCURACY_M) {
        const segment = current.segments[current.segments.length - 1]!;
        const last = segment[segment.length - 1];
        const time = Math.floor(geo.timestamp / 1000);
        const moved = last ? distanceM([last[0], last[1]], point) : Infinity;
        if (!last || moved >= RECORD_MIN_MOVE_M || time - last[2] >= RECORD_MAX_INTERVAL_S) {
          const altitude = geo.coords.altitude === null ? null : Math.round(geo.coords.altitude * 10) / 10;
          const recorded: RecordedPoint = [point[0], point[1], time, altitude];
          const next = { ...current, segments: [...current.segments.slice(0, -1), [...segment, recorded]] };
          recordingRef.current = next;
          setRecording(next);
          saveRecording(next);

          // Annonce à chaque kilomètre parcouru.
          const done = recordedDistanceM(next.segments);
          const km = Math.floor(done / 1000);
          if (km > 0 && !announcedRef.current.has(`km-${km}`)) {
            announcedRef.current.add(`km-${km}`);
            const remaining = Math.max(0, totalM - (alongRef.current ?? 0));
            say(t("Kilomètre {{km}}. Il reste {{remaining}}.", { km, remaining: formatKm(remaining) }));
          }
        }
      }

      if (accuracy > RECORD_ACCURACY_M) return;

      // Écart au tracé.
      if (located.offRouteM > OFF_ROUTE_M) {
        offRouteCountRef.current += 1;
        if (offRouteCountRef.current >= 2 && !offRouteRef.current) {
          offRouteRef.current = true;
          setOffRoute(true);
          navigator.vibrate?.([200, 100, 200]);
          say(t("Attention, tu t'éloignes du parcours."));
        }
      } else if (located.offRouteM < BACK_ON_ROUTE_M) {
        offRouteCountRef.current = 0;
        if (offRouteRef.current) {
          offRouteRef.current = false;
          setOffRoute(false);
          say(t("Tu es de retour sur le parcours."));
        }
      }

      // Indications de direction (parcours générés).
      if (!offRouteRef.current && route.instructions?.length) {
        const upcoming = nextInstruction(route.instructions, cumulative, located.alongM);
        if (upcoming) {
          const key = `${upcoming.instruction.at}-${upcoming.instruction.type}`;
          const text = instructionText(upcoming.instruction);
          if (upcoming.inM <= ANNOUNCE_NEAR_M && !announcedRef.current.has(`near-${key}`)) {
            announcedRef.current.add(`near-${key}`);
            announcedRef.current.add(`far-${key}`);
            say(text);
          } else if (upcoming.inM <= ANNOUNCE_FAR_M && !announcedRef.current.has(`far-${key}`)) {
            announcedRef.current.add(`far-${key}`);
            say(t("Dans {{distance}}, {{instruction}}", { distance: roundedMeters(upcoming.inM), instruction: text.charAt(0).toLowerCase() + text.slice(1) }));
          }
        }
      }

      // Arrivée : bout du tracé atteint (après en avoir parcouru l'essentiel pour une boucle).
      const doneM = recordingRef.current ? recordedDistanceM(recordingRef.current.segments) : 0;
      if (
        !announcedRef.current.has("arrival") &&
        located.alongM >= totalM - 40 &&
        (!route.isLoop || doneM >= totalM * 0.6)
      ) {
        announcedRef.current.add("arrival");
        setArrived(true);
        say(t("Arrivée ! Pense à terminer l'enregistrement."));
      }
    },
    [route, cumulative, totalM, say, t],
  );

  const onGeoError = useCallback(
    (error: GeolocationPositionError) => {
      setGeoError(
        error.code === error.PERMISSION_DENIED
          ? t("Autorise l'accès à ta position pour suivre le parcours.")
          : t("Position GPS introuvable pour le moment. Reste à découvert, ça peut prendre quelques secondes."),
      );
    },
    [t],
  );

  useEffect(() => {
    if (phase !== "active" || !("geolocation" in navigator)) return;
    watchRef.current = navigator.geolocation.watchPosition(onPosition, onGeoError, {
      enableHighAccuracy: true,
      maximumAge: 2000,
      timeout: 30_000,
    });
    return () => {
      if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
      watchRef.current = null;
    };
  }, [phase, onPosition, onGeoError]);

  /* ---------- Actions ---------- */
  function start() {
    if (!id) return;
    if (!("geolocation" in navigator)) {
      setGeoError(t("Ton navigateur ne donne pas accès à la position."));
      return;
    }
    const existing = recordingRef.current;
    const next: StoredRecording = existing
      ? { ...existing, paused: false, segments: [...existing.segments, []] }
      : { routeId: id, segments: [[]], paused: false, startedAt: Date.now() };
    recordingRef.current = next;
    setRecording(next);
    saveRecording(next);
    // Une première phrase prononcée au clic : autorise la voix sur iPhone.
    say(route?.instructions?.length ? t("C'est parti ! Je t'indique les changements de direction.") : t("C'est parti ! Suis le balisage, je te préviens si tu t'éloignes du parcours."));
    setPhase("active");
  }

  function togglePause() {
    const current = recordingRef.current;
    if (!current) return;
    const next = current.paused
      ? { ...current, paused: false, segments: [...current.segments, []] }
      : { ...current, paused: true };
    recordingRef.current = next;
    setRecording(next);
    saveRecording(next);
  }

  function finish() {
    const current = recordingRef.current;
    if (current) {
      const next = { ...current, paused: true, segments: current.segments.filter((segment) => segment.length > 0) };
      recordingRef.current = next;
      setRecording(next);
      saveRecording(next);
    }
    window.speechSynthesis?.cancel();
    setPhase("finished");
  }

  function discard() {
    if (id) clearRecording(id);
    recordingRef.current = null;
    setRecording(null);
    navigate(`/parcours/${id}`);
  }

  function toggleVoice() {
    const next = !voiceOn;
    setVoiceOn(next);
    localStorage.setItem(VOICE_KEY, next ? "on" : "off");
    if (!next) window.speechSynthesis?.cancel();
  }

  if (loadError) {
    return (
      <div className="follow-page follow-page--message">
        <p>{loadError}</p>
        <NavLink to="/explorer?onglet=parcours">{t("Voir les parcours")}</NavLink>
      </div>
    );
  }
  if (!route) {
    return (
      <div className="follow-page follow-page--message">
        <p>{t("Chargement du parcours...")}</p>
      </div>
    );
  }

  const { color } = getSportVisual(route.sports.find((sport) => !sport.derived)?.name ?? route.sports[0]?.name ?? "");
  const segments = recording?.segments ?? [];
  const doneM = recordedDistanceM(segments);
  const lastSegment = segments[segments.length - 1];
  const runningS =
    recordedDurationS(segments) +
    (phase === "active" && recording && !recording.paused && lastSegment?.length
      ? Math.max(0, Math.floor(now / 1000) - lastSegment[lastSegment.length - 1]![2])
      : 0);
  const remainingM = track ? Math.max(0, totalM - track.alongM) : totalM;
  const upcoming = track && route.instructions?.length ? nextInstruction(route.instructions, cumulative, track.alongM) : null;
  const guidance = offRoute
    ? {
        icon: <AlertTriangle size={22} />,
        title: t("Hors du parcours"),
        detail: track ? t("à {{distance}} du tracé", { distance: roundedMeters(track.offRouteM) }) : undefined,
        alert: true,
      }
    : arrived
      ? { icon: <Flag size={22} />, title: t("Arrivée !"), detail: undefined, alert: false }
      : upcoming
        ? {
            icon: <Navigation size={22} />,
            title: instructionText(upcoming.instruction),
            detail: t("dans {{distance}}", { distance: roundedMeters(upcoming.inM) }),
            alert: false,
          }
        : {
            icon: <Navigation size={22} />,
            title: route.source === "OSM" ? t("Suis le balisage") : t("Suis le tracé"),
            detail: position ? t("Sur le parcours") : t("Recherche de ta position…"),
            alert: false,
          };

  if (phase === "finished") {
    return (
      <FollowSummary
        routeId={route.id}
        routeName={route.name}
        segments={segments}
        onDiscard={discard}
        onResume={() => start()}
      />
    );
  }

  return (
    <div className="follow-page">
      <div className="follow-page__map">
        <Suspense fallback={null}>
          <FollowMap coordinates={route.coordinates} color={color} position={position} follow={follow} onFollowChange={setFollow} />
        </Suspense>
      </div>

      <header className="follow-page__top">
        <button
          type="button"
          className="follow-page__round"
          aria-label={t("Quitter le suivi")}
          onClick={() => (phase === "active" ? finish() : navigate(`/parcours/${route.id}`))}
        >
          <X size={20} />
        </button>
        {phase === "active" && (
          <div className={`follow-page__banner${guidance.alert ? " follow-page__banner--alert" : ""}`} role="status" aria-live="polite">
            {guidance.icon}
            <span>
              <strong>{guidance.title}</strong>
              {guidance.detail && <small>{guidance.detail}</small>}
            </span>
          </div>
        )}
      </header>

      {!follow && position && (
        <button type="button" className="follow-page__recenter" onClick={() => setFollow(true)}>
          <Crosshair size={18} />
          {t("Recentrer")}
        </button>
      )}

      <section className="follow-page__panel">
        <h1 className="follow-page__name">{route.name}</h1>
        {geoError && <p className="follow-page__error">{geoError}</p>}

        {phase === "ready" ? (
          <>
            {recording && (
              <p className="follow-page__note">
                {t("Une sortie de {{distance}} est déjà enregistrée sur ce parcours : elle reprendra là où tu t'es arrêté.", {
                  distance: formatKm(recordedDistanceM(recording.segments)),
                })}
              </p>
            )}
            <ul className="follow-page__tips">
              <li>{t("Garde la page ouverte et n'appuie pas sur le bouton de verrouillage du téléphone : sur un site web, le suivi s'arrête quand l'écran s'éteint.")}</li>
              <li>{t("Pour courir téléphone en poche, touche « Verrouiller l'écran » : il passe au noir, ignore les touches et la voix continue.")}</li>
              <li>{t("Sur iPhone, désactive le mode Économie d'énergie pendant la sortie : il peut éteindre l'écran quand même.")}</li>
              <li>{t("Ta trace reste sur ton téléphone. À la fin, tu choisis de l'envoyer vers Strava ou de la télécharger.")}</li>
              <li>{t("Tracé et indications sont des estimations : fie-toi toujours au terrain et à la signalisation.")}</li>
            </ul>
            <div className="follow-page__actions">
              {recording && (
                <button type="button" className="follow-page__btn" onClick={finish}>
                  <Square size={16} />
                  {t("Terminer la sortie")}
                </button>
              )}
              <button type="button" className="follow-page__btn follow-page__btn--primary" onClick={start}>
                <Play size={18} />
                {recording ? t("Reprendre") : t("Démarrer")}
              </button>
            </div>
          </>
        ) : (
          <>
            <dl className="follow-page__stats">
              <div>
                <dt>{t("Parcouru")}</dt>
                <dd>{formatKm(doneM)}</dd>
              </div>
              <div>
                <dt>{t("Durée")}</dt>
                <dd>{formatClock(runningS)}</dd>
              </div>
              <div>
                <dt>{t("Reste")}</dt>
                <dd>{formatKm(remainingM)}</dd>
              </div>
            </dl>
            {recording?.paused && <p className="follow-page__note">{t("En pause : la trace n'est pas enregistrée.")}</p>}
            <button type="button" className="follow-page__btn follow-page__btn--lock" onClick={() => setLocked(true)}>
              <Lock size={16} />
              {t("Verrouiller l'écran")}
            </button>
            <div className="follow-page__actions">
              <button
                type="button"
                className="follow-page__btn follow-page__btn--icon"
                onClick={toggleVoice}
                aria-pressed={voiceOn}
                aria-label={voiceOn ? t("Couper la voix") : t("Activer la voix")}
              >
                {voiceOn ? <Volume2 size={18} /> : <VolumeX size={18} />}
              </button>
              <button type="button" className="follow-page__btn" onClick={togglePause}>
                {recording?.paused ? <Play size={16} /> : <Pause size={16} />}
                {recording?.paused ? t("Reprendre") : t("Pause")}
              </button>
              <button type="button" className="follow-page__btn follow-page__btn--primary" onClick={finish}>
                <Square size={16} />
                {t("Terminer")}
              </button>
            </div>
          </>
        )}
      </section>

      {phase === "active" && locked && (
        <FollowLock
          icon={guidance.icon}
          title={guidance.title}
          detail={guidance.detail}
          alert={guidance.alert}
          stats={[
            { label: t("Parcouru"), value: formatKm(doneM) },
            { label: t("Durée"), value: formatClock(runningS) },
            { label: t("Reste"), value: formatKm(remainingM) },
          ]}
          paused={Boolean(recording?.paused)}
          voiceOn={voiceOn}
          onUnlock={() => setLocked(false)}
        />
      )}
    </div>
  );
}

function formatClock(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = Math.floor(totalSeconds % 60);
  const pad = (value: number) => String(value).padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

/** Fin de sortie : résumé, envoi vers Strava, GPX, suppression. */
function FollowSummary({
  routeId,
  routeName,
  segments,
  onDiscard,
  onResume,
}: {
  routeId: string;
  routeName: string;
  segments: RecordedPoint[][];
  onDiscard: () => void;
  onResume: () => void;
}) {
  const { t } = useTranslation();
  const [stravaLinked, setStravaLinked] = useState<boolean | null>(null);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<RecordingUploadResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pointCount = segments.reduce((sum, segment) => sum + segment.length, 0);
  const durationS = recordedDurationS(segments);
  const doneM = recordedDistanceM(segments);
  const canSend = pointCount >= 2 && durationS >= 60;

  useEffect(() => {
    if (!STRAVA_ENABLED) return;
    fetchStravaStatus()
      .then((status) => setStravaLinked(status.linked))
      .catch(() => setStravaLinked(false));
  }, []);

  async function send() {
    setSending(true);
    setError(null);
    try {
      setResult(await uploadRecording(routeId, segments));
    } catch (err) {
      setError(t(stravaErrorMessage(err, "Impossible d'envoyer la sortie vers Strava pour le moment.")));
    } finally {
      setSending(false);
    }
  }

  function download() {
    const blob = new Blob([recordingGpx(routeName, segments)], { type: "application/gpx+xml" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `sortie-${new Date((segments[0]?.[0]?.[2] ?? Date.now() / 1000) * 1000).toISOString().slice(0, 10)}.gpx`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="follow-page follow-page--summary">
      <section className="follow-page__summary">
        <h1>{t("Sortie terminée")}</h1>
        <p className="follow-page__route">{routeName}</p>
        <dl className="follow-page__stats">
          <div>
            <dt>{t("Distance")}</dt>
            <dd>{formatKm(doneM)}</dd>
          </div>
          <div>
            <dt>{t("Durée")}</dt>
            <dd>{formatDuration(Math.max(1, Math.round(durationS / 60)))}</dd>
          </div>
          <div>
            <dt>{t("Moyenne")}</dt>
            <dd>{durationS > 0 ? `${((doneM / durationS) * 3.6).toFixed(1).replace(".", ",")} km/h` : "—"}</dd>
          </div>
        </dl>

        {!canSend && <p className="follow-page__note">{t("Trace trop courte pour être envoyée ou téléchargée.")}</p>}

        {STRAVA_ENABLED && canSend && (
          <div className="follow-page__strava">
            {result ? (
              <p className="follow-page__success">
                {result.status === "processing"
                  ? t("Sortie envoyée : Strava la traite encore, elle apparaîtra dans quelques minutes.")
                  : result.status === "duplicate"
                    ? t("Cette sortie est déjà sur Strava.")
                    : t("Sortie publiée sur Strava !")}{" "}
                {result.activityUrl && (
                  <a href={result.activityUrl} target="_blank" rel="noreferrer">
                    {t("Voir sur Strava")} <ExternalLink size={12} />
                  </a>
                )}
              </p>
            ) : stravaLinked === false ? (
              <>
                <p className="follow-page__note">
                  {t("Relie ton compte Strava pour y envoyer ta sortie. Elle reste sur ton téléphone en attendant.")}
                </p>
                <button type="button" className="follow-page__btn follow-page__btn--strava" onClick={() => void startStravaConnect()}>
                  {t("Relier Strava")}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="follow-page__btn follow-page__btn--strava"
                onClick={() => void send()}
                disabled={sending || stravaLinked === null}
              >
                {sending ? t("Envoi vers Strava…") : t("Envoyer vers Strava")}
              </button>
            )}
            {error && <p className="follow-page__error">{error}</p>}
          </div>
        )}

        <div className="follow-page__actions follow-page__actions--column">
          {canSend && (
            <button type="button" className="follow-page__btn" onClick={download}>
              <Download size={16} />
              {t("Télécharger le GPX de ma sortie")}
            </button>
          )}
          {!result && (
            <button type="button" className="follow-page__btn" onClick={onResume}>
              <Play size={16} />
              {t("Reprendre la sortie")}
            </button>
          )}
          <button type="button" className="follow-page__btn follow-page__btn--danger" onClick={onDiscard}>
            {result ? <X size={16} /> : <Trash2 size={16} />}
            {result ? t("Fermer") : t("Supprimer cette sortie")}
          </button>
        </div>
        <p className="follow-page__muted">
          {t("La trace n'est gardée que sur ton téléphone, jusqu'à ce que tu la supprimes ; l'envoi vers Strava ne la conserve pas sur nos serveurs.")}
        </p>
      </section>
    </div>
  );
}
