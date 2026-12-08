import { useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { NavLink } from "react-router-dom";
import { Check, X } from "lucide-react";
import { isAxiosError } from "axios";
import { birthDateError } from "../../../lib/age";
import BirthDateField from "../../BirthDateField/BirthDateField";
import TerritoryPicker, { useSignupTerritory } from "../../TerritoryPicker/TerritoryPicker";
import PasswordInput from "../../PasswordInput/PasswordInput";
import api from "../../../lib/axios";
import { useAuth } from "../../../contexts/AuthContext";
import { useGoogleAuth, useGoogleButton } from "../../../hooks/useGoogleAuth";
import ModaleBienvenue from "../../ModaleBienvenue/ModaleBienvenue";
import "./ModaleRegisterContent.scss";
import { useBranding, useTerritory } from "../../../contexts/TerritoryContext";
import { useTranslation } from "react-i18next";
import LanguagePicker from "../../LanguagePicker/LanguagePicker";
import { currentLanguage } from "../../../i18n";
import {
  loadTerritoryTheme,
  THEME_CSS_VARS,
  ASSET_CSS_VARS,
  resolveTerritoryAsset,
  probeImage,
  type TerritoryTheme,
} from "../../../lib/territoryAssets";

interface ModaleContentProps {
  isOpen: boolean;
  onClose: () => void;
  onSwitchToLogin: () => void;
}

interface RegisterResponse {
  success: boolean;
  message: string;
  token: string;
}

export default function ModaleRegisterContent({
  isOpen,
  onClose,
  onSwitchToLogin,
}: ModaleContentProps) {
  const { brandName, asset } = useBranding();
  const { t } = useTranslation();
  const { publicTerritories, testTerritories } = useTerritory();
  const { login, getLastLoginFailureReason } = useAuth();
  const [pseudo, setPseudo] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [birthDate, setBirthDate] = useState("");
  const { territoryCode: signupTerritory, setTerritoryCode: setSignupTerritory } = useSignupTerritory();
  const [previewTheme, setPreviewTheme] = useState<TerritoryTheme>({});
  const [previewEmblem, setPreviewEmblem] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showWelcome, setShowWelcome] = useState(false);
  const [termsAcceptedGoogle, setTermsAcceptedGoogle] = useState(false);
  const [birthDateGoogle, setBirthDateGoogle] = useState("");

  function handleSocialAuthSuccess() {
    onClose();
    setShowWelcome(true);
  }

  const googleAuth = useGoogleAuth({ onSuccess: handleSocialAuthSuccess });
  const { buttonRef: googleButtonRef } = useGoogleButton(googleAuth.handleCredential);

  const passwordsMismatch =
    confirmPassword.length > 0 && password !== confirmPassword;
  const passwordsMatch =
    confirmPassword.length > 0 && password === confirmPassword;

  // Aperçu de marque : les couleurs de la modale (bouton, focus...) suivent
  // le territoire sélectionné dans TerritoryPicker, scopé à .modale-register-
  // content (jamais document.documentElement) — un simple aperçu avant
  // inscription ne doit jamais modifier le thème global de l'app pour un
  // visiteur qui n'a encore rien choisi. $rouge/$rouge2/$jaune/$jaune2 lisent
  // déjà var(--brand-primary(-dark)/--brand-accent(-dark), repli 66) — cf.
  // variables.scss — donc définir ces variables ici suffit à retenter tout
  // ce qui, dans la modale, utilise déjà ces couleurs de marque.
  useEffect(() => {
    const territory =
      publicTerritories.find((t) => t.code === signupTerritory) ??
      testTerritories.find((t) => t.code === signupTerritory);
    let cancelled = false;
    loadTerritoryTheme(territory?.assetsPath).then((theme) => {
      if (!cancelled) setPreviewTheme(theme);
    });

    // Même logique de repli que TerritoryContext : un territoire sans
    // assetsPath (le 66) n'a pas d'emblème propre, on laisse le mixin SCSS
    // retomber sur son repli codé en dur plutôt que de fixer explicitement
    // la même URL ici. Pour un territoire avec assetsPath, on vérifie que
    // le fichier existe réellement avant de l'appliquer (jamais d'image
    // cassée si l'emblème n'a pas été déposé pour ce territoire).
    const assetsPath = territory?.assetsPath;
    if (!assetsPath) {
      setPreviewEmblem(null);
    } else {
      const url = resolveTerritoryAsset(assetsPath, "emblem");
      probeImage(url).then((exists) => {
        if (!cancelled) setPreviewEmblem(exists ? url : null);
      });
    }

    return () => {
      cancelled = true;
    };
  }, [signupTerritory, publicTerritories, testTerritories]);

  // Logo du territoire choisi à l'inscription (repli : territoire actif).
  const signupAssetsPath =
    (publicTerritories.find((t) => t.code === signupTerritory) ??
      testTerritories.find((t) => t.code === signupTerritory))?.assetsPath;
  const previewLogo = signupAssetsPath ? resolveTerritoryAsset(signupAssetsPath, "logo") : asset("logo");

  const previewStyle = {
    ...Object.fromEntries(
      Object.entries(THEME_CSS_VARS)
        .map(([key, cssVar]) => [cssVar, previewTheme[key as keyof TerritoryTheme]])
        .filter(([, value]) => value),
    ),
    ...(previewEmblem && ASSET_CSS_VARS.emblem
      ? { [ASSET_CSS_VARS.emblem]: `url("${previewEmblem}")` }
      : {}),
  } as React.CSSProperties;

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
      setPseudo("");
      setEmail("");
      setPassword("");
      setConfirmPassword("");
      setTermsAccepted(false);
      setBirthDate("");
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

  if (showWelcome) {
    return (
      <ModaleBienvenue
        isOpen={showWelcome}
        onClose={() => {
          setShowWelcome(false);
          onClose();
        }}
      />
    );
  }

  if (!isOpen) return null;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);

    if (password !== confirmPassword) {
      setError(t("Les mots de passe ne correspondent pas."));
      return;
    }

    const birthDateProblem = birthDateError(birthDate);
    if (birthDateProblem) {
      setError(t(birthDateProblem));
      return;
    }

    if (!termsAccepted) {
      setError(
        t("Tu dois accepter les Mentions Légales et la Politique de confidentialité pour créer un compte.")
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await api.post<RegisterResponse>("/api/auth/register", {
        pseudo,
        email,
        password,
        termsAccepted,
        birthDate,
        language: currentLanguage(),
        ...(signupTerritory ? { territoryCode: signupTerritory } : {}),
      });
      if (import.meta.env.DEV) {
        console.debug("ModaleRegister: register successful");
      }
      // Le compte est déjà créé côté backend à ce stade (201 reçu) : une
      // erreur ici ne doit jamais être présentée comme un échec de
      // création de compte, cf. rapport § bug inscription→connexion.
      const ok = await login(res.data.token);
      if (ok) {
        onClose();
        setShowWelcome(true);
      } else if (getLastLoginFailureReason() === "storage") {
        setError(
          t("Ton compte a été créé, mais ton navigateur bloque la mémorisation de la connexion (navigation privée ou extension). Connecte-toi manuellement."),
        );
      } else {
        setError(t("Ton compte a été créé, mais impossible de récupérer ton profil. Réessaie de te connecter."));
      }
    } catch (err) {
      const message =
        isAxiosError<{ message?: string }>(err) && err.response?.data?.message
          ? t(err.response.data.message)
          : t("Impossible de créer le compte. Vérifie tes informations.");
      setError(message);
    } finally {
      setIsSubmitting(false);
    }
  }

  return createPortal(
    <div className="modale-register-overlay" onClick={onClose}>
      <div
        className="modale-register-content"
        role="dialog"
        aria-modal="true"
        style={previewStyle}
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          className="modale-register-content__close"
          onClick={onClose}
          aria-label={t("Fermer")}
        >
          <X size={20} />
        </button>
        {googleAuth.state.step === "newAccount" ? (
          <div className="container-modaleRegister">
            <img className="modal-brand" src={previewLogo} alt="" />
            <h3 className="container-modaleRegister__h3">{t("Finalise ton inscription")}</h3>
            <h4 className="container-modaleRegister__h4">
              {t("Connecté·e avec {{email}}", { email: googleAuth.state.email })}
            </h4>

            <section className="container-modaleRegister__section">
              <LanguagePicker id="google-language-r" />
              <TerritoryPicker id="google-territory-r" value={signupTerritory} onChange={setSignupTerritory} />
              <BirthDateField id="google-birthdate-r" value={birthDateGoogle} onChange={setBirthDateGoogle} />
              <label htmlFor="google-terms" className="container-modaleRegister__checkboxLabel">
                <input
                  id="google-terms"
                  type="checkbox"
                  checked={termsAcceptedGoogle}
                  onChange={(event) => setTermsAcceptedGoogle(event.target.checked)}
                  className="container-modaleRegister__checkbox"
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
                <p className="container-modaleRegister__error">{t(googleAuth.error)}</p>
              )}

              <button
                type="button"
                className="container-modaleRegister__submit"
                disabled={googleAuth.isSubmitting}
                onClick={() => googleAuth.completeSignup(termsAcceptedGoogle, signupTerritory, birthDateGoogle)}
              >
                {googleAuth.isSubmitting ? t("Création...") : t("Créer mon compte")}
              </button>
              <p className="container-modaleRegister__register">
                <button
                  type="button"
                  className="container-modaleRegister__switch"
                  onClick={() => googleAuth.reset()}
                >
                  {t("Annuler")}
                </button>
              </p>
            </section>
          </div>
        ) : googleAuth.state.step === "linkPending" ? (
          <div className="container-modaleRegister">
            <img className="modal-brand" src={previewLogo} alt="" />
            <h3 className="container-modaleRegister__h3">{t("Compte déjà existant")}</h3>

            <section className="container-modaleRegister__section">
              <p className="container-modaleRegister__info">
                {t(
                  "Un compte {{brand}} existe déjà avec {{email}}. Connecte-toi avec ton mot de passe pour associer Google à ce compte.",
                  { brand: brandName, email: googleAuth.state.email },
                )}
              </p>

              <button
                type="button"
                className="container-modaleRegister__submit"
                onClick={() => {
                  googleAuth.reset();
                  onSwitchToLogin();
                }}
              >
                {t("Se connecter")}
              </button>
            </section>
          </div>
        ) : (
          <div className="container-modaleRegister">
            <img className="modal-brand" src={previewLogo} alt="" />
            <h3 className="container-modaleRegister__h3">{t("Créer un compte")}</h3>
            <h4 className="container-modaleRegister__h4">
              {t("Rejoins la communauté {{brand}} et vis l'aventure avec nous !", { brand: brandName })}
            </h4>

            <section className="container-modaleRegister__section">
              <form
                id="register-form"
                className="container-modaleRegister__form"
                onSubmit={handleSubmit}
              >
                <LanguagePicker id="register-language" />
                <TerritoryPicker id="register-territory" value={signupTerritory} onChange={setSignupTerritory} />

                <label
                  htmlFor="pseudo"
                  className="container-modaleRegister__label"
                >
                  {t("Pseudo")}
                </label>
                <input
                  id="pseudo"
                  type="text"
                  required
                  value={pseudo}
                  onChange={(event) => setPseudo(event.target.value)}
                  className="container-modaleRegister__input"
                />

                <label
                  htmlFor="email"
                  className="container-modaleRegister__label"
                >
                  {t("Adresse e-mail")}
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="container-modaleRegister__input"
                />

                <label
                  htmlFor="password"
                  className="container-modaleRegister__label"
                >
                  {t("Mot de passe")}
                </label>
                <PasswordInput
                  id="password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="container-modaleRegister__input"
                />

                <label
                  htmlFor="confirmPassword"
                  className="container-modaleRegister__label"
                >
                  {t("Confirmation du mot de passe")}
                </label>
                <PasswordInput
                  id="confirmPassword"
                  required
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  className={`container-modaleRegister__input${passwordsMismatch ? " container-modaleRegister__input--error" : ""}`}
                />
                {passwordsMismatch && (
                  <p className="container-modaleRegister__passwordHint container-modaleRegister__passwordHint--error">
                    <X size={12} /> {t("Les mots de passe ne correspondent pas")}
                  </p>
                )}
                {passwordsMatch && (
                  <p className="container-modaleRegister__passwordHint container-modaleRegister__passwordHint--ok">
                    <Check size={12} /> {t("Les mots de passe correspondent")}
                  </p>
                )}

                <BirthDateField id="register-birthdate" value={birthDate} onChange={setBirthDate} />

                <label
                  htmlFor="termsAccepted"
                  className="container-modaleRegister__checkboxLabel"
                >
                  <input
                    id="termsAccepted"
                    type="checkbox"
                    required
                    checked={termsAccepted}
                    onChange={(event) => setTermsAccepted(event.target.checked)}
                    className="container-modaleRegister__checkbox"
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

                {error && (
                  <p className="container-modaleRegister__error">{error}</p>
                )}

                <button
                  type="submit"
                  className="container-modaleRegister__submit"
                  disabled={isSubmitting || !termsAccepted}
                >
                  {isSubmitting ? t("Création...") : t("Créer mon compte")}
                </button>
              </form>

              <p className="container-modaleRegister__register">
                {t("Déjà un compte ?")}{" "}
                <button
                  type="button"
                  className="container-modaleRegister__switch"
                  onClick={onSwitchToLogin}
                >
                  {t("Se connecter")}
                </button>
              </p>

              <div className="container-modaleRegister__divider">
                <span>{t("ou continuer avec")}</span>
              </div>

              <div className="container-modaleRegister__social">
                <span className="container-modaleRegister__googleSlot" ref={googleButtonRef} />
              </div>

              {googleAuth.error && (
                <p className="container-modaleRegister__error">{t(googleAuth.error)}</p>
              )}
            </section>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
