import { Link } from "react-router-dom";
import { useAuth } from "../../../contexts/AuthContext";
import { useBranding, useTerritory } from "../../../contexts/TerritoryContext";
import TerritorySwitcher from "../../TerritorySwitcher/TerritorySwitcher";
import { useTranslation } from "react-i18next";
import "./Bonjour.scss";

type BonjourProps = {
  onNavigate?: () => void;
};

/**
 * En-tête du menu burger. Membre : lien vers le profil, et à côté (jamais à
 * l'intérieur du lien) le changement de territoire. Visiteur : un mot
 * d'accueil, sans territoire (il se choisit à l'inscription).
 */
export default function Bonjour({ onNavigate }: BonjourProps) {
  const { t } = useTranslation();
  const { asset } = useBranding();
  const { user } = useAuth();
  const { activeTerritory } = useTerritory();

  if (!user) {
    return (
      <div className="container-bonjour container-bonjour--visitor">
        <p className="container-bonjour__name">{t("Bonjour !👋")}</p>
        <p className="container-bonjour__p">{t("Prêt pour de nouvelles aventures ?")}</p>
      </div>
    );
  }

  return (
    <div className="container-bonjour">
      <Link to="/profile" className="container-bonjour__profile" onClick={onNavigate}>
        <img
          src={user.avatar || asset("avatarDefault")}
          alt=""
          height={52}
          width={52}
          className="container-bonjour__img"
        />
        <span className="container-bonjour__texts">
          <span className="container-bonjour__name">{user.pseudo}</span>
          <span className="container-bonjour__p">{t("Voir mon profil")}</span>
        </span>
      </Link>
      {activeTerritory && <TerritorySwitcher className="container-bonjour__territory" />}
    </div>
  );
}
