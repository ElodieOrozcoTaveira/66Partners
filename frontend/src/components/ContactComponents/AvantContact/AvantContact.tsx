import { ArrowRight } from "lucide-react";
import "./AvantContact.scss";
import { NavLink } from "react-router-dom";

import { useTranslation } from "react-i18next";
export default function AvantContact() {
  const { t } = useTranslation();
  return (
    <>
      <div className="container-avantcontact">
        <h2 className="container-avantcontact__h2">{t("Avant de nous contacter")}</h2>
        <p className="container-avantcontact__p">
          {t("Consulte notre FAQ, tu y trouveras peut-être la réponse à ta question.")}
        </p>
        <section className="container-avantcontact__button">
          <NavLink to="/FAQ" className="container-avantcontact__btnfaq">
            <a className="container-avantcontact__btnfaq">
              {t("Voir la FAQ")}{" "}
              <ArrowRight
                className="container-avantcontact__fleche"
                size={14}
                color="var(--brand-primary-dark, #C62828)"
              />
            </a>
          </NavLink>
        </section>
      </div>
    </>
  );
}
