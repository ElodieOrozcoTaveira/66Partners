import { ArrowRight } from "lucide-react";
import "./AvantContact.scss";
import { NavLink } from "react-router-dom";

export default function AvantContact() {
  return (
    <>
      <div className="container-avantcontact">
        <h2 className="container-avantcontact__h2">Avant de nous contacter</h2>
        <p className="container-avantcontact__p">
          Consulte notre FAQ, tu y trouveras peut-être la réponse à ta question.
        </p>
        <section className="container-avantcontact__button">
          <NavLink to="/FAQ" className="container-avantcontact__btnfaq">
            <a className="container-avantcontact__btnfaq">
              Voir la FAQ{" "}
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
