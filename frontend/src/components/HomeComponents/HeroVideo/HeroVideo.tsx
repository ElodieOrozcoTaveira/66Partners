import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { useTranslation } from "react-i18next";
import { PHONE_QUERY, useMediaQuery } from "../../../hooks/useMediaQuery";
import "./HeroVideo.scss";

// Boucles muettes par territoire ; les autres gardent leur photo.
const HERO_VIDEOS: Record<string, { desktop: string; phone: string }> = {
  "66": { desktop: "/video/hero-66-desktop.mp4", phone: "/video/hero-66-mobile.mp4" },
};

type NavigatorExtras = Navigator & {
  /** Safari iOS : site lancé depuis l'écran d'accueil. */
  standalone?: boolean;
  /** Chrome/Android uniquement. */
  connection?: { saveData?: boolean; effectiveType?: string };
};

function isInstalledApp(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as NavigatorExtras).standalone === true
  );
}

/** Économie de données ou réseau lent : la photo suffit. */
function isConnectionLimited(): boolean {
  const nav = window.navigator as NavigatorExtras;
  return (
    nav.connection?.saveData === true ||
    /2g|3g/.test(nav.connection?.effectiveType ?? "")
  );
}

/**
 * Vidéo d'ambiance du hero, posée sur la photo. Elle n'est téléchargée qu'une
 * fois la page chargée et n'apparaît qu'en lecture : si elle est bloquée ou
 * trop lente, la photo reste simplement affichée.
 *
 * Dans le navigateur, elle est réservée aux visiteurs (les membres connaissent
 * déjà le site) ; dans l'app installée, tout le monde la voit.
 */
export default function HeroVideo({ territoryCode, isMember }: { territoryCode: string; isMember: boolean }) {
  const { t } = useTranslation();
  const isPhone = useMediaQuery(PHONE_QUERY);
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const videoRef = useRef<HTMLVideoElement>(null);
  const [pageLoaded, setPageLoaded] = useState(document.readyState === "complete");
  const [installed] = useState(isInstalledApp);
  const [limited] = useState(isConnectionLimited);
  const [visible, setVisible] = useState(false);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (pageLoaded) return;
    const onLoad = () => setPageLoaded(true);
    window.addEventListener("load", onLoad);
    return () => window.removeEventListener("load", onLoad);
  }, [pageLoaded]);

  const sources = HERO_VIDEOS[territoryCode];
  const src = sources && (isPhone ? sources.phone : sources.desktop);
  const enabled = Boolean(src) && pageLoaded && !limited && !reducedMotion && (installed || !isMember);

  // Lecture seulement quand le hero est à l'écran (batterie).
  useEffect(() => {
    const video = videoRef.current;
    if (!enabled || !video) return;
    // React ne pose pas l'attribut `muted`, exigé par iOS pour l'autoplay.
    video.muted = true;
    if (paused) {
      video.pause();
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) video.play().catch(() => undefined);
      else video.pause();
    });
    observer.observe(video);
    return () => observer.disconnect();
  }, [enabled, paused, src]);

  if (!enabled) return null;

  return (
    <>
      <video
        key={src}
        ref={videoRef}
        className={`hero-video${visible ? " is-visible" : ""}`}
        src={src}
        muted
        loop
        playsInline
        preload="auto"
        disablePictureInPicture
        aria-hidden="true"
        tabIndex={-1}
        onPlaying={() => setVisible(true)}
        onError={() => setVisible(false)}
      />
      {visible && (
        <button
          type="button"
          className="hero-video__toggle"
          aria-label={paused ? t("Relancer la vidéo de fond") : t("Mettre en pause la vidéo de fond")}
          onClick={() => setPaused((value) => !value)}
        >
          {paused ? <Play size={15} /> : <Pause size={15} />}
        </button>
      )}
    </>
  );
}
