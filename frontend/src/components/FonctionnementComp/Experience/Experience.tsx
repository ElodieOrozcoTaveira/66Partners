import { Handshake, MapPin, Star, Trophy } from "lucide-react";
import { useTranslation } from "react-i18next";
import "./Experience.scss";

const POINTS = [
  { icone: MapPin, titre: "100 % local", description: "Des activités près de chez toi." },
  { icone: Trophy, titre: "Communauté", description: "Active et bienveillante." },
  { icone: Handshake, titre: "Confiance", description: "Signalement et blocage en un clic." },
  { icone: Star, titre: "Partage", description: "Rencontres et dépassement de soi." },
];

export default function Experience() {
  const { t } = useTranslation();
  return (
    <section className="experience page-container">
      <h2 className="experience__titre">{t("Une expérience 100 % locale et conviviale")}</h2>
      <ul className="experience__grid">
        {POINTS.map((point) => {
          const Icon = point.icone;
          return (
            <li key={point.titre} className="experience__item">
              <span className="experience__icon">
                <Icon size={22} />
              </span>
              <strong>{t(point.titre)}</strong>
              <span>{t(point.description)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
