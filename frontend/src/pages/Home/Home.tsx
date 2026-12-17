import { useEffect, useState, lazy, Suspense } from "react";
import { ArrowRight, BellRing, CheckCircle2, Compass, Languages, MapPin, Route, Sparkles } from "lucide-react";
import { NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import "./Home.scss";

// Chargées à la demande : ces modales embarquent react-icons (
// FcGoogle — aucun équivalent lucide-react disponible), sinon présentes dans
// le bundle initial via la Home (seule page conservée hors code-splitting —
// cf. audit performance P1).
const ModaleContent = lazy(
  () => import("../../components/ModaleConnexion/ModaleContent/ModaleContent"),
);
const ModaleRegisterContent = lazy(
  () => import("../../components/ModaleRegister/ModaleRegisteContent/ModaleRegisterContent"),
);
import HeroVideo from "../../components/HomeComponents/HeroVideo/HeroVideo";
import SportsMarquee from "../../components/HomeComponents/SportsMarquee/SportsMarquee";
import Bento from "../../components/HomeComponents/Bento/Bento";
import ActivitésProche from "../../components/HomeComponents/ActivitésProche/AcitivtésProche";
import HowItWorks from "../../components/HomeComponents/HowItWorks/HowItWorks";
import PourquoiHome from "../../components/HomeComponents/Pourquoi/PourquoiHome";
import NouveauLook, { NOUVEAU_LOOK_ID } from "../../components/HomeComponents/NouveauLook/NouveauLook";
import OseCreer from "../../components/HomeComponents/OseCreer/OseCreer";
import SuisNous from "../../components/HomeComponents/Facebook/SuisNous";
import { useBranding } from "../../contexts/TerritoryContext";

import { useTranslation } from "react-i18next";
export default function Home() {
  const { t } = useTranslation();
  const { code, taglineLeadLines, taglineAccent, asset, brandName, territoryIn, territoryName } = useBranding();
  const { user, token } = useAuth();
  const navigate = useNavigate();
  const [activeModal, setActiveModal] = useState<"login" | "register" | null>(null);

  useEffect(() => {
    if (activeModal && user) {
      setActiveModal(null);
      navigate("/explorer");
    }
  }, [activeModal, user, navigate]);

  function handleExplorerClick(event: React.MouseEvent<HTMLAnchorElement>) {
    if (!user) {
      event.preventDefault();
      setActiveModal("login");
    }
  }

  const openRegister = () => (user ? navigate("/dashboard") : setActiveModal("register"));

  // Bandeau « Nouveau » du hero : les nouveautés défilent une à une.
  const scrollToNouveauLook = (event: React.MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    document.getElementById(NOUVEAU_LOOK_ID)?.scrollIntoView({ behavior: "smooth" });
  };
  const news = [
    {
      key: "look",
      icon: Sparkles,
      label: t("{{brand}} s'est refait une beauté", { brand: brandName }),
      href: `#${NOUVEAU_LOOK_ID}`,
      onClick: scrollToNouveauLook,
    },
    {
      key: "langues",
      icon: Languages,
      label: t("Le site parle français, anglais et espagnol"),
      href: `#${NOUVEAU_LOOK_ID}`,
      onClick: scrollToNouveauLook,
    },
    {
      key: "parcours",
      icon: Route,
      label: t("Découvre les parcours autour de toi"),
      href: "/explorer?onglet=parcours",
      onClick: (event: React.MouseEvent<HTMLAnchorElement>) => {
        event.preventDefault();
        if (user) navigate("/explorer?onglet=parcours");
        else setActiveModal("login");
      },
    },
  ];
  const [newsIndex, setNewsIndex] = useState(0);
  const [newsPaused, setNewsPaused] = useState(false);

  useEffect(() => {
    if (newsPaused) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setNewsIndex((index) => (index + 1) % news.length);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [newsPaused, news.length]);

  return (
    <>
      {/* Premier écran : hero + bandeau des sports, le reste arrive au scroll. */}
      <div className="home-first-screen">
        <section className="home-hero">
          <div className="home-hero__banner page-container">
            <img className="home-hero__bg" src={asset("hero")} alt="" />
            {/* Visiteurs seulement : les membres connaissent déjà le site. */}
            {!token && <HeroVideo territoryCode={code} />}
            <div className="home-hero__overlay" />
            <div className="home-hero__intro">
              <div
                className="home-hero__new"
                onMouseEnter={() => setNewsPaused(true)}
                onMouseLeave={() => setNewsPaused(false)}
                onFocus={() => setNewsPaused(true)}
                onBlur={() => setNewsPaused(false)}
              >
                <span className="home-hero__new-tag">
                  <Sparkles size={12} strokeWidth={2.6} /> {t("Nouveau")}
                </span>
                <span className="home-hero__new-track" aria-live="off">
                  {news.map((item, index) => {
                    const Icon = item.icon;
                    const active = index === newsIndex;
                    return (
                      <a
                        key={item.key}
                        href={item.href}
                        onClick={item.onClick}
                        className={`home-hero__new-item${active ? " is-active" : ""}`}
                        aria-hidden={!active}
                        tabIndex={active ? 0 : -1}
                      >
                        <Icon size={14} strokeWidth={2.4} />
                        <span className="home-hero__new-text">{item.label}</span>
                        <ArrowRight size={14} />
                      </a>
                    );
                  })}
                </span>
                <span className="home-hero__new-dots" role="tablist" aria-label={t("Nouveautés")}>
                  {news.map((item, index) => (
                    <button
                      key={item.key}
                      type="button"
                      role="tab"
                      aria-selected={index === newsIndex}
                      aria-label={item.label}
                      className={index === newsIndex ? "is-active" : ""}
                      onClick={() => setNewsIndex(index)}
                    />
                  ))}
                </span>
              </div>
              <h1 className="home-hero__titre">
                {taglineLeadLines.map((line) => (
                  <span key={line} className="home-hero__titre-ligne">{t(line)}</span>
                ))}
                <span className="home-hero__titre-ligne home-hero__titre-accent">
                  {/^Ton (\S+)\.$/.test(taglineAccent)
                    ? t("Ton {{code}}.", { code: taglineAccent.slice(4, -1) })
                    : t(taglineAccent)}
                </span>
              </h1>
              <p className="home-hero__soustitre">
                {t("La plateforme qui regroupe tous les sportifs.")} <br></br> {t("Trouve des partenaires, rejoins une sortie en un clic et retrouve le groupe sur place.")}
              </p>
              <div className="home-hero__actions">
                <NavLink to="/explorer" className="btn btn--primary" onClick={handleExplorerClick}>
                  <Compass size={18} /> {t("Découvrir les activités")}
                </NavLink>
                <button type="button" className="btn btn--light" onClick={openRegister}>
                  {user ? t("Mon tableau de bord") : t("Créer mon compte")} <ArrowRight size={17} />
                </button>
              </div>
            </div>

            <div className="home-hero__toasts" aria-hidden="true">
              <div className="home-hero__toast">
                <span className="home-hero__toast-icon">
                  <MapPin size={16} />
                </span>
                {t("Des sorties près de chez toi")}
              </div>
              <div className="home-hero__toast">
                <span className="home-hero__toast-icon home-hero__toast-icon--accent">
                  <BellRing size={16} />
                </span>
                {t("Rappel : c'est demain !")}
              </div>
              <div className="home-hero__toast">
                <span className="home-hero__toast-icon home-hero__toast-icon--ok">
                  <CheckCircle2 size={16} />
                </span>
                {t("Demande acceptée · Footing du dimanche")}
              </div>
            </div>
          </div>
        </section>

        <SportsMarquee />
      </div>

      <Suspense fallback={null}>
        <ModaleContent
          isOpen={activeModal === "login"}
          onClose={() => setActiveModal(null)}
          onSwitchToRegister={() => setActiveModal("register")}
        />
        <ModaleRegisterContent
          isOpen={activeModal === "register"}
          onClose={() => setActiveModal(null)}
          onSwitchToLogin={() => setActiveModal("login")}
        />
      </Suspense>

      <OseCreer onRequireAccount={() => setActiveModal("register")} />
      <ActivitésProche />
      <HowItWorks />
      <Bento />
      <PourquoiHome />
      <NouveauLook />
      <SuisNous />

      <section className="home-final page-container">
        <div className="home-final__inner" style={{ backgroundImage: `url(${asset("cover")})` }}>
          <div className="home-final__tint" />
          <div className="home-final__content">
            <h2 className="home-final__titre">{t("Prêt à bouger {{in}}\u00a0?", { in: territoryIn, territory: territoryName })}</h2>
            <p className="home-final__texte">
              {t("Rejoins la communauté {{brand}} : c'est gratuit, et ta prochaine sortie est peut-être déjà en ligne.", { brand: brandName })}
            </p>
            <div className="home-final__actions">
              <NavLink to="/explorer" className="btn btn--accent" onClick={handleExplorerClick}>
                <Compass size={18} /> {t("Voir les activités")}
              </NavLink>
              {!user ? (
                <button type="button" className="btn btn--light" onClick={() => setActiveModal("register")}>
                  {t("Créer mon compte")}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
