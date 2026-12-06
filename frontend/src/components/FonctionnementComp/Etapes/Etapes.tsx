import { MessageCircle, Search, UserPlus, Users } from "lucide-react";
import "./Etapes.scss";

const ETAPES = [
  {
    icone: UserPlus,
    titre: "Crée ton compte",
    description: "Inscris-toi en quelques secondes et complète ton profil sportif.",
  },
  {
    icone: Search,
    titre: "Trouve une activité",
    description: "Recherche ou filtre les activités qui te correspondent : sport, lieu, date, niveau…",
  },
  {
    icone: Users,
    titre: "Rejoins et participe",
    description: "Demande à rejoindre et échange avec les autres participants.",
  },
  {
    icone: MessageCircle,
    titre: "Partage ta passion",
    description: "Profite, progresse et crée des liens autour du sport !",
  },
];

export default function Etapes() {
  return (
    <section className="etapes page-container" aria-label="Les étapes">
      <ol className="etapes__grid">
        {ETAPES.map((etape, index) => {
          const Icon = etape.icone;
          return (
            <li key={etape.titre} className="etapes__card">
              <div className="etapes__top">
                <span className="etapes__icon">
                  <Icon size={22} />
                </span>
                <span className="etapes__number">{index + 1}</span>
              </div>
              <h2 className="etapes__titre">{etape.titre}</h2>
              <p className="etapes__p">{etape.description}</p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
