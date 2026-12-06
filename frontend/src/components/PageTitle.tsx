import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { useBranding } from "../contexts/TerritoryContext";

// Titre de l'onglet (et des résultats Google) par page : « Sports · 66Partners ».
// Premier segment de l'URL, en minuscules (les routes ne tiennent pas compte
// de la casse : /FAQ et /faq mènent à la même page).
const TITLES: Record<string, string> = {
  sports: "Sports",
  pourquoi66: "Pourquoi nous",
  contact: "Contact",
  faq: "Questions fréquentes",
  confidentialite: "Politique de confidentialité",
  mentionslegales: "Mentions légales",
  "mot-de-passe-oublie": "Mot de passe oublié",
  "reinitialiser-mot-de-passe": "Nouveau mot de passe",
  "verifier-email": "Confirmation de l'email",
  fonctionnement: "Comment ça marche",
  explorer: "Activités",
  activities: "Activité",
  profile: "Profil",
  dashboard: "Tableau de bord",
  "mesactivités": "Mes activités",
  messages: "Messages",
  admin: "Administration",
};

function pageLabel(pathname: string): string | null {
  const segments = decodeURIComponent(pathname).toLowerCase().split("/").filter(Boolean);
  if (segments.length === 0) return null;
  if (segments[0] === "mesactivités" && segments[1] === "nouvelle") return "Créer une activité";
  return TITLES[segments[0]!] ?? "Page introuvable";
}

export default function PageTitle() {
  const { pathname } = useLocation();
  const { brandName } = useBranding();

  useEffect(() => {
    const label = pageLabel(pathname);
    document.title = label ? `${label} · ${brandName}` : brandName;
  }, [pathname, brandName]);

  return null;
}
