import { ShieldCheck } from 'lucide-react';
import { useTranslation } from "react-i18next";
import './Satisfaction.scss';

export default function Satisfaction() {
  const { t } = useTranslation();
    return(
        <>
            <div className="container-satisfaction">
                <h2 className="container-satisfaction__icon"><ShieldCheck color='var(--brand-primary, #E6392E)' size={30}/></h2>
                <h3 className="container-satisfaction__h3">{t("Votre satisfaction est notre priorité.")}</h3>
                <p className="container-satisfaction__p">{t("On met tout en œuvre pour t'apporter une réponse claire et rapide.")}</p>
                
                <div className="container-satisfaction__underline"></div>
            </div>
        </>
    )
}