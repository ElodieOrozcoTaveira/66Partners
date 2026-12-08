import {
  CalendarPlus,
  MapPin,
  ShieldAlert,
  Sparkles,
  UsersRound,
} from "lucide-react";
import "./PourquoiHome.scss";
import { useBranding } from "../../../contexts/TerritoryContext";

import { useTranslation } from "react-i18next";
const ROUGE = "var(--brand-primary, #C4121A)";

export default function PourquoiHome() {
  const { t } = useTranslation();
  const { brandName, territoryOf, territoryName, inseeDepartmentCode } = useBranding();
  const choix = [
    {
      id: 1,
      icone: UsersRound,
      titre: "Communauté locale",
      description: t("Rejoins une communauté de sportifs passionnés dans le {{code}}.", { code: inseeDepartmentCode }),
    },
    {
      id: 2,
      icone: ShieldAlert,
      titre: "Sécurité & Bienveillance",
      description:
        "Un environnement respectueux et sécurisé pour tous les niveaux.",
    },
    {
      id: 3,
      icone: CalendarPlus,
      titre: "Activités Flexibles",
      description: "Crée ou rejoins des sorties quand tu veux, comme tu veux.",
    },
    {
      id: 4,
      icone: MapPin,
      titre: t("Découvre le {{code}}", { code: inseeDepartmentCode }),
      description:
        t("Explore les plus beaux spots sportifs {{of}}.", { of: territoryOf, territory: territoryName }),
    },
    {
      id: 5,
      icone: Sparkles,
      titre: "Gratuit & Accessible",
      description:
        "L'inscription est gratuite et toutes les fonctionnalités de base aussi !",
    },
  ];

  return (
    <section className="pourquoi page-container" aria-labelledby="pourquoi-titre">
      <div className="pourquoi__head">
        <span className="eyebrow eyebrow--center">{t("Pourquoi")} {brandName}</span>
        <h2 id="pourquoi-titre" className="pourquoi__titre">
          {t("Une communauté locale,")}
          <br />
          {t("bienveillante et gratuite.")}
        </h2>
        <p className="pourquoi__p">{t("Tout ce qu'il faut pour pratiquer ton sport en toute confiance.")}</p>
      </div>

      <div className="pourquoi__grid">
        {choix.map((choice) => {
          const Icon = choice.icone;

          return (
            <article key={choice.id} className="pourquoi__card">
              <span className="pourquoi__icon">
                <Icon color={ROUGE} size={22} />
              </span>
              <h3>{t(choice.titre)}</h3>
              <p>{t(choice.description)}</p>
            </article>
          );
        })}
      </div>
    </section>
  );
}
