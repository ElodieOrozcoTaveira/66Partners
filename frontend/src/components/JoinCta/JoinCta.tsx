import { lazy, Suspense, useState } from "react";
import { NavLink } from "react-router-dom";
import { ArrowRight, Compass, UserPlus } from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import { useTranslation } from "react-i18next";
import "./JoinCta.scss";

const ModaleContent = lazy(() => import("../ModaleConnexion/ModaleContent/ModaleContent"));
const ModaleRegisterContent = lazy(
  () => import("../ModaleRegister/ModaleRegisteContent/ModaleRegisterContent"),
);

/**
 * Bloc d'appel en bas des pages secondaires (Comment ça marche, Pourquoi) :
 * même famille que la fin de l'accueil. Membre connecté : vers les activités.
 */
export default function JoinCta({ title, text }: { title: string; text: string }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [activeModal, setActiveModal] = useState<"login" | "register" | null>(null);

  return (
    <section className="join-cta page-container">
      <div className="join-cta__inner">
        <h2 className="join-cta__title">{title}</h2>
        <p className="join-cta__text">{text}</p>
        {user ? (
          <NavLink to="/explorer" className="btn btn--accent">
            <Compass size={18} /> {t("Voir les activités")} <ArrowRight size={16} />
          </NavLink>
        ) : (
          <button type="button" className="btn btn--accent" onClick={() => setActiveModal("register")}>
            <UserPlus size={18} /> {t("Créer mon compte")}
          </button>
        )}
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
    </section>
  );
}
