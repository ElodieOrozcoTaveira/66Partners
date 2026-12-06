import { Calendar, MapPin, ShieldCheck, Users } from "lucide-react";
import JoinCta from "../../JoinCta/JoinCta";
import "./Cases.scss";

const CASES = [
  {
    icone: Users,
    titre: "Une communauté active",
    paragraphe: "Rencontre des passionnés, partage tes expériences et participe à des sorties près de chez toi.",
  },
  {
    icone: ShieldCheck,
    titre: "Sécurité et confiance",
    paragraphe: "Emails confirmés, signalement et blocage en un clic, et une modération attentive.",
  },
  {
    icone: MapPin,
    titre: "Des activités pour tous",
    paragraphe: "Trouve ou propose des activités adaptées à tous les niveaux et à toutes les envies.",
  },
  {
    icone: Calendar,
    titre: "Organisation simplifiée",
    paragraphe: "Gère tes sorties facilement : discussion de groupe, rappels et covoiturage.",
  },
];

export default function Cases() {
  return (
    <>
      <section className="cases page-container">
        <ul className="cases__grid">
          {CASES.map((item) => {
            const Icon = item.icone;
            return (
              <li key={item.titre} className="cases__card">
                <span className="cases__icon">
                  <Icon size={22} />
                </span>
                <div>
                  <h2 className="cases__titre">{item.titre}</h2>
                  <p className="cases__p">{item.paragraphe}</p>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <JoinCta
        title="Prêt à vivre l'aventure avec nous ?"
        text="Rejoins la communauté : c'est gratuit et ça prend moins d'une minute."
      />
    </>
  );
}
