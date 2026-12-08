
import { useTranslation } from "react-i18next";import './BarreSport.scss';

export default function BarreSport() {
  const { t } = useTranslation();
    return(
        <div>
            {t("Hello")}
        </div>
    )
}