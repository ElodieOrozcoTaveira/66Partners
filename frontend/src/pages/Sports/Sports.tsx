import { useEffect, useMemo, useState, type SyntheticEvent } from "react";
import { NavLink } from "react-router-dom";
import { Calendar, Heart, Users } from "lucide-react";
import api from "../../lib/axios";
import { useAuth } from "../../contexts/AuthContext";
import { getSportShadow, getSportVisual } from "../../lib/sportVisuals";
import { getSportPhoto } from "../../lib/sportPhotos";
import ModaleContent from "../../components/ModaleConnexion/ModaleContent/ModaleContent";
import ModaleRegisterContent from "../../components/ModaleRegister/ModaleRegisteContent/ModaleRegisterContent";
import "./Sports.scss";
import HeroSport from "../../components/SportsComponents/HeroSport/HeroSport";
import Recherche from "../../components/SportsComponents/Recherche/Recheche";
import ContactSport from "../../components/SportsComponents/ContactSport/ContactSport";

import { useTranslation } from "react-i18next";
const DEFAULT_PHOTO = "/66partners/landscape.webp";

function handlePhotoError(event: SyntheticEvent<HTMLImageElement>) {
  event.currentTarget.onerror = null;
  event.currentTarget.src = DEFAULT_PHOTO;
}

interface Sport {
  id: string;
  name: string;
  activitiesCount: number;
  participantsCount: number;
  favoritesCount: number;
}

interface SportsResponse {
  success: boolean;
  sports: Sport[];
}

interface FavoritesResponse {
  success: boolean;
  sportIds: string[];
}

export default function Sports() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [sports, setSports] = useState<Sport[]>([]);
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [activeModal, setActiveModal] = useState<"login" | "register" | null>(
    null,
  );

  useEffect(() => {
    api
      .get<SportsResponse>("/api/sports")
      .then((res) => setSports(res.data.sports))
      .catch(() => setError(t("Impossible de charger la liste des sports.")))
      .finally(() => setIsLoading(false));
  }, []);

  useEffect(() => {
    if (!user) {
      setFavoriteIds(new Set());
      return;
    }

    api
      .get<FavoritesResponse>("/api/sports/favorites/mine")
      .then((res) => setFavoriteIds(new Set(res.data.sportIds)))
      .catch(() => setFavoriteIds(new Set()));
  }, [user]);

  function handleToggleFavorite(sportId: string) {
    if (!user) {
      setActiveModal("login");
      return;
    }

    const wasFavorited = favoriteIds.has(sportId);

    setFavoriteIds((prev) => {
      const next = new Set(prev);
      if (wasFavorited) {
        next.delete(sportId);
      } else {
        next.add(sportId);
      }
      return next;
    });
    setSports((prev) =>
      prev.map((sport) =>
        sport.id === sportId
          ? {
              ...sport,
              favoritesCount: sport.favoritesCount + (wasFavorited ? -1 : 1),
            }
          : sport,
      ),
    );

    api.post(`/api/sports/${sportId}/favorite`).catch(() => {
      setFavoriteIds((prev) => {
        const next = new Set(prev);
        if (wasFavorited) {
          next.add(sportId);
        } else {
          next.delete(sportId);
        }
        return next;
      });
      setSports((prev) =>
        prev.map((sport) =>
          sport.id === sportId
            ? {
                ...sport,
                favoritesCount: sport.favoritesCount + (wasFavorited ? 1 : -1),
              }
            : sport,
        ),
      );
    });
  }

  const filteredSports = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) return sports;
    return sports.filter((sport) =>
      sport.name.toLowerCase().includes(normalizedQuery),
    );
  }, [sports, query]);

  if (isLoading) return <p className="sports-state">{t("Chargement...")}</p>;
  if (error) return <p className="sports-state">{error}</p>;

  return (
    <>
      <HeroSport />
      {/* Marge sur les côtés, comme le reste de la page (collée aux bords sur mobile sinon). */}
      <div className="page-container">
        <Recherche value={query} onChange={setQuery} />
      </div>
      <div className="container-sports">
        {filteredSports.length === 0 ? (
          <p className="sports-state">
            {t("Aucun sport ne correspond à ta recherche.")}
          </p>
        ) : (
          <ul className="container-sports__list">
            {filteredSports.map((sport) => {
              const { icon: Icon, color } = getSportVisual(sport.name);
              return (
                <li
                  key={sport.id}
                  className="sport-card"
                  style={{ boxShadow: `0 4px 14px ${getSportShadow(color)}` }}
                >
                  <NavLink
                    to={`/explorer?sport=${sport.id}`}
                    className="sport-card__link"
                    aria-label={t("Voir les activités {{sport}}", { sport: t(sport.name) })}
                  >
                    <div className="sport-card__thumb">
                      <img
                        src={getSportPhoto(sport.name)}
                        alt={t(sport.name)}
                        className="sport-card__photo"
                        loading="lazy"
                        onError={handlePhotoError}
                      />
                      <span
                        className="sport-card__badge"
                        style={{ backgroundColor: color }}
                      >
                        <Icon color="#FFFFFF" size={16} />
                      </span>
                    </div>

                    <h3 className="sport-card__name">{t(sport.name)}</h3>

                    {/* Pas de « 0 sortie · 0 participant » : un sport sans
                        sortie invite plutôt à lancer la première. */}
                    <div className="sport-card__stats">
                      {sport.activitiesCount === 0 ? (
                        <span className="sport-card__stat sport-card__stat--first">
                          <Calendar size={13} />
                          {t("Lance la 1re sortie")}
                        </span>
                      ) : (
                        <>
                          <span className="sport-card__stat">
                            <Calendar size={13} />
                            {sport.activitiesCount === 1
                              ? t("{{count}} sortie", { count: 1 })
                              : t("{{count}} sorties", { count: sport.activitiesCount })}
                          </span>
                          {sport.participantsCount > 0 && (
                            <span className="sport-card__stat">
                              <Users size={13} />
                              {sport.participantsCount === 1
                                ? t("{{count}} participant", { count: 1 })
                                : t("{{count}} participants", { count: sport.participantsCount })}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </NavLink>

                  <button
                    type="button"
                    className={`sport-card__favorite${favoriteIds.has(sport.id) ? " sport-card__favorite--active" : ""}`}
                    onClick={() => handleToggleFavorite(sport.id)}
                    aria-label={
                      favoriteIds.has(sport.id)
                        ? t("Retirer {{sport}} des favoris", { sport: t(sport.name) })
                        : t("Ajouter {{sport}} aux favoris", { sport: t(sport.name) })
                    }
                    aria-pressed={favoriteIds.has(sport.id)}
                  >
                    <Heart
                      size={16}
                      fill={favoriteIds.has(sport.id) ? "currentColor" : "none"}
                    />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <ContactSport />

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
    </>
  );
}
