import { Link } from "react-router-dom";
import { Compass, House, MapPinned } from "lucide-react";
import "./NotFound.scss";
import { useBranding } from "../../contexts/TerritoryContext";

import { useTranslation } from "react-i18next";
export default function NotFound() {
  const { t } = useTranslation();
  const { asset, brandName } = useBranding();
  return (
    <div className="notfound-page">
      <div className="notfound-page__card">
        <img src={asset("logo")} alt={brandName} className="notfound-page__logo" />

        <span className="notfound-page__icon">
          <Compass size={26} strokeWidth={2.2} />
        </span>

        <p className="notfound-page__code">404</p>
        <h1 className="notfound-page__title">{t("Page introuvable")}</h1>
        <p className="notfound-page__text">
          {t("Cette page n'existe pas ou a été déplacée. Repars à l'aventure et retrouve ton chemin vers")} {brandName}.
        </p>

        <div className="notfound-page__actions">
          <Link to="/" className="notfound-page__primary">
            <House size={16} strokeWidth={2.2} />
            {t("Retour à l'accueil")}
          </Link>
          <Link to="/sports" className="notfound-page__secondary">
            <MapPinned size={16} strokeWidth={2.2} />
            {t("Découvrir les sports")}
          </Link>
        </div>
      </div>
    </div>
  );
}
