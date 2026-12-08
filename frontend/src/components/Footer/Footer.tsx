import { MapPin } from "lucide-react";
import { NavLink } from "react-router-dom";
import { FaFacebook } from "react-icons/fa";
import { SiInstagram } from "react-icons/si";
import "./Footer.scss";
import Fleche from "../Fleche/Fleche";
import { useBranding } from "../../contexts/TerritoryContext";
import { useTranslation } from "react-i18next";

interface FooterProps {
  /** Masqué en mobile/tablette, visible seulement à partir du laptop */
  hideOnMobile?: boolean;
}

/** Pied de page de la refonte : sobre, colonnes de liens (inspiré de Rovent). */
export default function Footer({ hideOnMobile = false }: FooterProps) {
  const { asset, territoryOf, territoryName, brandName } = useBranding();
  const { t } = useTranslation();

  return (
    <footer className={`container-footer${hideOnMobile ? " container-footer--laptop-only" : ""}`}>
      <div className="container-footer__inner">
        <div className="container-footer__brand">
          <img src={asset("logo")} alt={`logo ${brandName}`} height={64} width={110} className="container-footer__img" />
          <p className="container-footer__tagline">
            {t("La plateforme qui connecte les sportifs {{of}}.", { of: territoryOf, territory: territoryName })}
          </p>
          <p className="container-footer__lieux">
            <MapPin size={14} />
            {territoryName ? `${territoryName}, France` : "France"}
          </p>
          <div className="container-footer__social">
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

        <nav className="container-footer__cols" aria-label={t("Pied de page")}>
          <div>
            <p className="container-footer__coltitle">{brandName}</p>
            <NavLink to="/sports">{t("Sports")}</NavLink>
            <NavLink to="/fonctionnement">{t("Comment ça marche")}</NavLink>
            <NavLink to="/pourquoi66">{t("Pourquoi {{brand}}", { brand: brandName })}</NavLink>
          </div>
          <div>
            <p className="container-footer__coltitle">{t("Aide")}</p>
            <NavLink to="/FAQ">{t("Questions fréquentes")}</NavLink>
            <NavLink to="/contact">{t("Contact")}</NavLink>
          </div>
          <div>
            <p className="container-footer__coltitle">{t("Légal")}</p>
            <NavLink to="/mentionslegales">{t("Mentions légales")}</NavLink>
            <NavLink to="/confidentialite">{t("Politique de confidentialité")}</NavLink>
          </div>
        </nav>
      </div>
      <p className="container-footer__copy">
        © {new Date().getFullYear()} {brandName} · {t("Tous droits réservés")}
        {/* Accès discret à l'espace admin : indispensable depuis l'app
            installée sur téléphone, qui n'a pas de barre d'adresse. */}
        {" · "}
        <NavLink to="/admin" className="container-footer__admin">
          Admin
        </NavLink>
      </p>
      <Fleche />
    </footer>
  );
}
