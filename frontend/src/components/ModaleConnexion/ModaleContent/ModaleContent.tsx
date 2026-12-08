import { useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { NavLink, useNavigate } from "react-router-dom";
import { HandMetal, X } from "lucide-react";
import BirthDateField from "../../BirthDateField/BirthDateField";
import TerritoryPicker, { useSignupTerritory } from "../../TerritoryPicker/TerritoryPicker";
import PasswordInput from "../../PasswordInput/PasswordInput";
import { isAxiosError } from "axios";
import api from "../../../lib/axios";
import { useAuth } from "../../../contexts/AuthContext";
import { useGoogleAuth, useGoogleButton } from "../../../hooks/useGoogleAuth";
import "./ModaleContent.scss";
import { useBranding } from "../../../contexts/TerritoryContext";
import MainLogo from "../../MainLogo/MainLogo";
import { useTranslation } from "react-i18next";
import LanguagePicker from "../../LanguagePicker/LanguagePicker";

interface ModaleContentProps {
  isOpen: boolean;
  onClose: () => void;
  onSwitchToRegister: () => void;
}

interface LoginResponse {
  success: boolean;
  message: string;
  token: string;
}

export default function ModaleContent({
  isOpen,
  onClose,
  onSwitchToRegister,
}: ModaleContentProps) {
  const { brandName } = useBranding();
  const { t } = useTranslation();
  const { login, getLastLoginFailureReason } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [termsAcceptedGoogle, setTermsAcceptedGoogle] = useState(false);
  const [birthDateGoogle, setBirthDateGoogle] = useState("");
  const { territoryCode: signupTerritory, setTerritoryCode: setSignupTerritory } = useSignupTerritory();

  function handleSocialAuthSuccess() {
    onClose();
    navigate("/dashboard");
  }

  const googleAuth = useGoogleAuth({ onSuccess: handleSocialAuthSuccess });
  const { buttonRef: googleButtonRef } = useGoogleButton(googleAuth.handleCredential);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    document.addEventListener("keydown", handleKeyDown);
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "";
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) {
      setEmail("");
      setPassword("");
      setError(null);
      setIsSubmitting(false);
      setTermsAcceptedGoogle(false);
      setBirthDateGoogle("");
      googleAuth.reset();
    }
    // googleAuth est recréé à chaque render (hooks locaux) :
    // seul isOpen doit déclencher cette remise à zéro.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Un compte {brandName} existe déjà avec l'email Google : préremplit
  // le formulaire mot de passe classique, déjà affiché juste en dessous.
  useEffect(() => {
    if (googleAuth.state.step === "linkPending") {
      setEmail(googleAuth.state.email);
    }
  }, [googleAuth.state]);

  if (!isOpen) return null;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      // Seul un échec de CET appel (401, réseau...) constitue un véritable
      // échec d'authentification — tout ce qui suit (login()) ne doit jamais
      // basculer vers l'inscription, cf. rapport § bug inscription→connexion.
      const res = await api.post<LoginResponse>("/api/auth/login", {
        email,
        password,
      });
      if (import.meta.env.DEV) {
        console.debug("ModaleContent: login successful");
      }

      const ok = await login(res.data.token);
      if (ok) {
        if (googleAuth.state.step === "linkPending") {
          await googleAuth.linkAfterPasswordLogin();
        }
        onClose();
        navigate("/dashboard");
      } else if (getLastLoginFailureReason() === "storage") {
        setError(
          t("Ton navigateur bloque la mémorisation de la connexion (navigation privée ou extension). Autorise le stockage local pour te connecter."),
        );
      } else {
        setError(t("Impossible de récupérer le profil. Réessaie plus tard."));
      }
    } catch (err) {
      // On reste sur la connexion pour laisser réessayer (une faute de frappe
      // ne doit pas envoyer vers l'inscription) ; « Pas encore de compte ? »
      // reste juste en dessous pour s'inscrire.
      const status = isAxiosError(err) ? err.response?.status : undefined;
      if (status === 401) {
        setError(t("Email ou mot de passe incorrect."));
      } else if (status === 429) {
        setError(t("Trop de tentatives de connexion. Réessaie dans quelques minutes."));
      } else {
        setError(t("Connexion impossible pour le moment. Vérifie ta connexion internet et réessaie."));
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return createPortal(
    <div className="modale-overlay" onClick={onClose}>
      <div
        className="modale-content"
        role="dialog"
        aria-modal="true"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          className="modale-content__close"
          onClick={onClose}
          aria-label={t("Fermer")}
        >
          <X size={20} />
        </button>
        {googleAuth.state.step === "newAccount" ? (
          <div className="container-modaleConnexion">
            <MainLogo height={36} className="modal-main-logo" />
            <h3 className="container-modaleConnexion__h3">{t("Finalise ton inscription")}</h3>
            <h4 className="container-modaleConnexion__h4">
              {t("Connecté·e avec {{email}}", { email: googleAuth.state.email })} <HandMetal size={12} color="var(--brand-accent-dark, #F4B400)" />
            </h4>

            <section className="container-modaleConnexion__section">
              <LanguagePicker id="google-language" />
              <TerritoryPicker id="google-territory" value={signupTerritory} onChange={setSignupTerritory} />
              <BirthDateField id="google-birthdate" value={birthDateGoogle} onChange={setBirthDateGoogle} />
              <label htmlFor="google-terms" className="container-modaleConnexion__checkboxLabel">
                <input
                  id="google-terms"
                  type="checkbox"
                  checked={termsAcceptedGoogle}
                  onChange={(event) => setTermsAcceptedGoogle(event.target.checked)}
                  className="container-modaleConnexion__checkbox"
                />
                {t("J\'ai lu et j\'accepte les")}{" "}
                <NavLink to="/mentionslegales" onClick={onClose}>
                  {t("Mentions Légales")}
                </NavLink>{" "}
                {t("et la")}{" "}
                <NavLink to="/confidentialite" onClick={onClose}>
                  {t("Politique de confidentialité")}
                </NavLink>{" "}
                {t("de {{brand}}, et je certifie avoir au moins 18 ans.", { brand: brandName })}
              </label>

              {googleAuth.error && (
                <p className="container-modaleConnexion__error">{t(googleAuth.error)}</p>
              )}

              <button
                type="button"
                className="container-modaleConnexion__submit"
                disabled={googleAuth.isSubmitting}
                onClick={() => googleAuth.completeSignup(termsAcceptedGoogle, signupTerritory, birthDateGoogle)}
              >
                {googleAuth.isSubmitting ? t("Création...") : t("Créer mon compte")}
              </button>
              <p className="container-modaleConnexion__register">
                <button
                  type="button"
                  className="container-modaleConnexion__switch"
                  onClick={() => googleAuth.reset()}
                >
                  {t("Annuler")}
                </button>
              </p>
            </section>
          </div>
        ) : (
          <div className="container-modaleConnexion">
            <MainLogo height={36} className="modal-main-logo" />
            <h3 className="container-modaleConnexion__h3">{t("Se connecter")}</h3>
            <h4 className="container-modaleConnexion__h4">
              {t("Bienvenue chez {{brand}}", { brand: brandName })} <HandMetal size={12} color="var(--brand-accent-dark, #F4B400)" />
            </h4>

            <section className="container-modaleConnexion__section">
              {googleAuth.state.step === "linkPending" && (
                <p className="container-modaleConnexion__info">
                  {t("Un compte existe déjà avec {{email}}. Connecte-toi avec ton mot de passe pour associer Google.", { email: googleAuth.state.email })}
                </p>
              )}

              <form
                id="login-form"
                className="container-modaleConnexion__form"
                onSubmit={handleSubmit}
              >
                <label
                  htmlFor="email"
                  className="container-modaleConnexion__label"
                >
                  {t("Adresse e-mail")}
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="container-modaleConnexion__input"
                />

                <label
                  htmlFor="password"
                  className="container-modaleConnexion__label"
                >
                  {t("Mot de passe")}
                </label>
                <PasswordInput
                  id="password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="container-modaleConnexion__input"
                />

                <NavLink
                  to="/mot-de-passe-oublie"
                  onClick={onClose}
                  className="container-modaleConnexion__forgot"
                >
                  {t("Mot de passe oublié ?")}
                </NavLink>

                {error && (
                  <p className="container-modaleConnexion__error">{error}</p>
                )}

                <button
                  type="submit"
                  className="container-modaleConnexion__submit"
                  disabled={isSubmitting}
                >
                  {isSubmitting ? t("Connexion...") : t("Se connecter")}
                </button>
              </form>

              <div className="container-modaleConnexion__divider">
                <span>{t("ou continuer avec")}</span>
              </div>

              <div className="container-modaleConnexion__social">
                <span className="container-modaleConnexion__googleSlot" ref={googleButtonRef} />
              </div>

              {googleAuth.error && googleAuth.state.step === "idle" && (
                <p className="container-modaleConnexion__error">{t(googleAuth.error)}</p>
              )}

              <p className="container-modaleConnexion__register">
                {t("Pas encore de compte ?")}{" "}
                <button
                  type="button"
                  className="container-modaleConnexion__switch"
                  onClick={onSwitchToRegister}
                >
                  {t("S'inscrire")}
                </button>
              </p>
            </section>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
