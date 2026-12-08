
import { useTranslation } from "react-i18next";import './Question.scss';

export default function Question() {
  const { t } = useTranslation();
    return(
        <>
            <div className="container-question">
                <h2 className="container-question__h2">{t("Une question urgente?")}</h2>
                <p className="container-question__p">{t("En cas d'urgence ou de danger immédiat, contactez les services d'urgence (112)")}</p>
            </div>
        </>
    )
}