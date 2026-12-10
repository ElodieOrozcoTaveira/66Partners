import { useState } from "react";
import { NavLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Route as RouteIcon, X } from "lucide-react";
import "./NewsBanner.scss";

const SEEN_KEY = "66partners-news-parcours";

/** Annonce unique aux membres : parcours et guidage (masquée une fois vue ou fermée). */
export default function NewsParcoursBanner() {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(() => localStorage.getItem(SEEN_KEY) === null);
  if (!visible) return null;

  const dismiss = () => {
    localStorage.setItem(SEEN_KEY, "seen");
    setVisible(false);
  };

  return (
    <aside className="news-banner" aria-label={t("Nouveau")}>
      <span className="news-banner__icon">
        <RouteIcon size={20} />
      </span>
      <div className="news-banner__text">
        <span className="news-banner__tag">{t("Nouveau")}</span>
        <strong>{t("Les parcours sont arrivés !")}</strong>
        <p>
          {t("Trouve des boucles de running, vélo ou rando près de chez toi, génère la tienne et laisse-toi guider à la voix.")}
        </p>
        <NavLink to="/explorer?onglet=parcours" className="news-banner__cta" onClick={dismiss}>
          {t("Découvrir les parcours")}
        </NavLink>
      </div>
      <button type="button" className="news-banner__close" onClick={dismiss} aria-label={t("Fermer")}>
        <X size={16} />
      </button>
    </aside>
  );
}
