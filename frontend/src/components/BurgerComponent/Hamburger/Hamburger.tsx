import {
  ChevronRight,
  CalendarSearch,
  Flag,
  Menu,
  MessageSquareMore,
  Plus,
  Route,
  X,
  type LucideIcon,
} from "lucide-react";
import { FaFacebook } from "react-icons/fa";
import { SiInstagram } from "react-icons/si";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, NavLink, useLocation } from "react-router-dom";
import "./Hamburger.scss";
import Connexion from "../Connexion/Connexion";
import Bonjour from "../Bonjour/Bonjour";
import { useAuth } from "../../../contexts/AuthContext";
import { useNotifications } from "../../../contexts/NotificationsContext";
import { useBranding } from "../../../contexts/TerritoryContext";
import { useTranslation } from "react-i18next";
import { LANGUAGES, setLanguage, type Language } from "../../../i18n";
import api from "../../../lib/axios";
import { toast } from "../../../lib/toast";

interface NavItem {
  to: string;
  label: string;
}

const PUBLIC_NAV_ITEMS: NavItem[] = [
  { to: "/", label: "Accueil" },
  { to: "/sports", label: "Sports" },
  { to: "/fonctionnement", label: "Comment ça marche" },
  { to: "/pourquoi66", label: "Pourquoi {brand}?" },
  { to: "/FAQ", label: "FAQ" },
  { to: "/contact", label: "Contact" },
];

// Connecté : les destinations principales sont en tuiles (cf. `tiles`), le
// profil passe par la carte du haut ; il ne reste ici que le secondaire.
const APP_NAV_ITEMS: NavItem[] = [
  { to: "/dashboard", label: "Accueil" },
  { to: "/sports", label: "Sports" },
  { to: "/FAQ", label: "FAQ" },
  { to: "/contact", label: "Contact" },
];

interface Tile {
  to: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  badge?: number;
}

export default function Hamburger() {
  const { brandName } = useBranding();
  const { t, i18n } = useTranslation();
  const { user, refreshUser } = useAuth();
  const { unreadMessagesCount, unreadActivitiesCount } = useNotifications();
  const location = useLocation();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [activeModal, setActiveModal] = useState<"login" | "register" | null>(
    null,
  );
  const navRef = useRef<HTMLElement>(null);
  const burgerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  // Deux menus peuvent être montés en même temps (Header masqué + photo de
  // couverture du profil) : identifiant propre à chacun.
  const panelId = useId();
  const navItems = (user ? APP_NAV_ITEMS : PUBLIC_NAV_ITEMS).map((item) => ({
    ...item,
    label: t(item.label).replace("{brand}", brandName),
  }));

  const pathname = decodeURIComponent(location.pathname);
  const onRoutesTab =
    pathname.startsWith("/parcours/") ||
    (pathname === "/explorer" && new URLSearchParams(location.search).get("onglet") === "parcours");
  const tiles: Tile[] = [
    {
      to: "/explorer",
      label: t("Activités"),
      icon: CalendarSearch,
      active: !onRoutesTab && (pathname === "/explorer" || pathname.startsWith("/activities/")),
    },
    { to: "/explorer?onglet=parcours", label: t("Parcours"), icon: Route, active: onRoutesTab },
    {
      to: "/mesactivités",
      label: t("Mes activités"),
      icon: Flag,
      active: pathname === "/mesactivités",
      badge: unreadActivitiesCount,
    },
    {
      to: "/messages",
      label: t("Messages"),
      icon: MessageSquareMore,
      active: pathname.startsWith("/messages"),
      badge: unreadMessagesCount,
    },
  ];
  const hasUnread = Boolean(user) && unreadMessagesCount + unreadActivitiesCount > 0;

  const toggleMenu = () => setIsMenuOpen((prev) => !prev);

  // Même enregistrement que sur la page Profil : appliquée tout de suite,
  // puis gardée sur le compte pour les autres appareils.
  async function chooseLanguage(language: Language) {
    if (language === i18n.language) return;
    setLanguage(language);
    if (!user) return;
    try {
      await api.patch("/api/users/me", { language });
      await refreshUser();
    } catch {
      toast.error(i18n.t("Impossible d'enregistrer la langue sur ton compte pour le moment."));
    }
  }

  // Toute navigation referme le menu (lien, déconnexion, connexion réussie).
  useEffect(() => {
    setIsMenuOpen(false);
  }, [location.key]);

  // Clavier : le focus entre dans le menu à l'ouverture, revient au bouton à
  // la fermeture ; Échap ferme, sauf si une fenêtre est ouverte par-dessus.
  useEffect(() => {
    if (!isMenuOpen) return;
    const burger = burgerRef.current;
    closeRef.current?.focus({ preventScroll: true });
    return () => burger?.focus({ preventScroll: true });
  }, [isMenuOpen]);

  useEffect(() => {
    if (!isMenuOpen || activeModal) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector(".territory-switcher__menu")) return;
      setIsMenuOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isMenuOpen, activeModal]);

  useEffect(() => {
    if (!isMenuOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      // Le menu déroulant de TerritorySwitcher est rendu via portail sur
      // <body> (cf. TerritorySwitcher.tsx), donc jamais un descendant DOM de
      // .navbar : sans cette exclusion, navRef.contains() le traite à tort
      // comme "en dehors" et referme tout le panneau burger en pleine
      // sélection d'un territoire. Détection par classe (générique, déjà
      // utilisée par ce composant partout ailleurs) plutôt qu'une référence
      // couplée à Bonjour/TerritorySwitcher.
      const insideTerritoryMenu = (target as Element | null)?.closest?.(".territory-switcher__menu");
      // Le panneau lui-même est désormais rendu via portail sur <body> (cf.
      // plus bas — un ancêtre de page (.page-transition) applique un
      // transform, ce qui transforme tout position:fixed descendant en
      // position relative à CET ancêtre plutôt qu'au viewport, cassant le
      // "hors écran" du panneau fermé quand Hamburger est monté dans une
      // page plutôt que dans le Header — cf. audit UX, overflow /profile) :
      // jamais un descendant DOM de .navbar, même égarement que pour le menu
      // territoire ci-dessus.
      const insideNavbarPanel = (target as Element | null)?.closest?.(".navbar-panel");
      if (
        navRef.current &&
        !navRef.current.contains(target) &&
        !insideTerritoryMenu &&
        !insideNavbarPanel
      ) {
        setIsMenuOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isMenuOpen]);

  // Empêche le scroll de la page derrière le panneau (même convention que
  // les modales de connexion/inscription) : sans ça, le fond défile encore
  // au doigt sous le panneau sur mobile, ce qui casse la sensation d'app.
  useEffect(() => {
    if (!isMenuOpen) return;

    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, [isMenuOpen]);

  return (
    <>
      <nav className="navbar" ref={navRef}>
        <button
          ref={burgerRef}
          type="button"
          className={`navbar-burger ${isMenuOpen ? "is-hidden" : ""}`}
          onClick={toggleMenu}
          aria-expanded={isMenuOpen}
          aria-controls={panelId}
          aria-label={isMenuOpen ? t("Fermer le menu") : t("Ouvrir le menu")}
        >
          <Menu />
          {hasUnread && <span className="navbar-burger__dot" aria-hidden="true" />}
        </button>
      </nav>
      {/*
        Rendu via portail sur <body> — pas seulement par convention (même
        technique que TerritorySwitcher/ConfirmDialog) mais par nécessité :
        .navbar-panel compte sur position:fixed pour glisser entièrement hors
        écran une fois fermé (transform: translateX(100%)), ce qui suppose
        qu'il soit positionné par rapport au viewport. Dès que Hamburger est
        monté à l'intérieur d'une page (ex. HeroProfile sur /profile) plutôt
        que dans le Header, l'ancêtre .page-transition applique un transform
        (même l'identité) qui redevient le point de référence de tout
        descendant position:fixed — le panneau fermé reste alors
        partiellement dans le viewport (~15px sur mobile), d'où le scroll
        horizontal parasite. Le portail le sort de cette chaîne d'ancêtres
        quel que soit l'endroit où <Hamburger/> est monté.
      */}
      {createPortal(
        <>
          <div
            className={`navbar-overlay ${isMenuOpen ? "show" : ""}`}
            onClick={toggleMenu}
            aria-hidden="true"
          />
          <div
            id={panelId}
            className={`navbar-panel ${isMenuOpen ? "show" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-label={t("Menu")}
          >
            <div className="navbar-panel__hero">
            <div className="navbar-panel__top">
              <div className="navbar-langs" role="group" aria-label={t("Langue")}>
                {LANGUAGES.map((language) => (
                  <button
                    key={language.code}
                    type="button"
                    lang={language.code}
                    aria-label={language.label}
                    aria-pressed={language.code === i18n.language}
                    onClick={() => void chooseLanguage(language.code)}
                  >
                    {language.code.toUpperCase()}
                  </button>
                ))}
              </div>
              {/* Au même endroit que le bouton d'ouverture. */}
              <button
                ref={closeRef}
                type="button"
                className="navbar-panel__close"
                onClick={toggleMenu}
                aria-label={t("Fermer le menu")}
              >
                <X size={22} />
              </button>
            </div>

            <Bonjour onNavigate={toggleMenu} />
            </div>

            <div className="navbar-panel__body">
              {user && (
                <>
                  <Link to="/mesactivités/nouvelle" className="navbar-create" onClick={toggleMenu}>
                    <Plus size={20} strokeWidth={2.6} />
                    {t("Créer une activité")}
                  </Link>
                  <ul className="navbar-tiles">
                    {tiles.map((tile) => (
                      <li key={tile.to}>
                        <Link to={tile.to} aria-current={tile.active ? "page" : undefined} onClick={toggleMenu}>
                          <tile.icon size={22} strokeWidth={2} aria-hidden="true" />
                          <span>{tile.label}</span>
                          {Boolean(tile.badge) && (
                            <span className="navbar-tiles__badge">{tile.badge! > 9 ? "9+" : tile.badge}</span>
                          )}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </>
              )}

              <ul className={`navbar-list${user ? " navbar-list--secondary" : ""}`}>
                {navItems.map((item) => (
                  <li key={item.to}>
                    <NavLink to={item.to} end={item.to === "/"} onClick={toggleMenu}>
                      {item.label}
                      <ChevronRight size={18} aria-hidden="true" />
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>

            <div className={`navbar-panel__bottom${user ? "" : " navbar-panel__bottom--visitor"}`}>
              <Connexion
                activeModal={activeModal}
                onOpenLogin={() => setActiveModal("login")}
                onOpenRegister={() => setActiveModal("register")}
                onClose={() => setActiveModal(null)}
              />
              <div className="navbar-panel__social">
                <a
                  href="https://www.instagram.com/66par.tners/"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t("Suivez-nous sur Instagram")}
                >
                  <SiInstagram size={17} />
                </a>
                <a
                  href="https://www.facebook.com/66Partners"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t("Suivez-nous sur Facebook")}
                >
                  <FaFacebook size={18} />
                </a>
              </div>
            </div>
          </div>
        </>,
        document.body,
      )}
    </>
  );
}
