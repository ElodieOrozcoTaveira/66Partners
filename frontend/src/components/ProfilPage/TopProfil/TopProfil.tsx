import { useState, type ReactNode } from "react";
import { MapPin } from "lucide-react";
import type { User } from "../../../contexts/AuthContext";
import ModaleEditProfil from "../ModaleEditProfil/ModaleEditProfil";
import { useTranslation } from "react-i18next";
import "./TopProfil.scss";

interface TopProfileProps {
  user: Pick<User, "pseudo" | "city"> | null;
  isOwnProfile?: boolean;
  /** Pastilles supplémentaires à côté de la ville (ex. Strava). */
  badges?: ReactNode;
}

/** Nom et ville (sur son propre profil, lien « Ajoute ta ville » si vide). */
export default function TopProfile({ user, isOwnProfile = true, badges }: TopProfileProps) {
  const { t } = useTranslation();
  const [isEditOpen, setIsEditOpen] = useState(false);
  const city = user?.city?.trim();

  return (
    <div className="container-topProfile">
      <h1 className="container-topProfile__h1">{user?.pseudo || "Profil"}</h1>

      {(city || badges || isOwnProfile) && (
        <div className="container-topProfile__meta">
          {city ? (
            <span className="container-topProfile__city">
              <MapPin size={15} strokeWidth={2.4} />
              {city}
            </span>
          ) : isOwnProfile ? (
            <button
              type="button"
              className="container-topProfile__city container-topProfile__city--add"
              onClick={() => setIsEditOpen(true)}
            >
              <MapPin size={15} strokeWidth={2.4} />
              {t("Ajoute ta ville")}
            </button>
          ) : null}
          {badges}
        </div>
      )}

      {/* Seulement pour « Ajoute ta ville » : le crayon de la couverture
          ouvre la même fenêtre (cf. HeroProfile). */}
      {isOwnProfile && !city && (
        <ModaleEditProfil isOpen={isEditOpen} onClose={() => setIsEditOpen(false)} />
      )}
    </div>
  );
}
