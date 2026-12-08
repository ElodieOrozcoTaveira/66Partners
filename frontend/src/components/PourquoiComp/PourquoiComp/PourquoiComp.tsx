import PageHero from "../../PageHero/PageHero";
import { useBranding } from "../../../contexts/TerritoryContext";

import { useTranslation } from "react-i18next";
export default function PourquoiComp() {
  const { t } = useTranslation();
  const { brandName } = useBranding();
  return (
    <PageHero
      eyebrow={`Pourquoi ${brandName}`}
      title={t("Une communauté sportive, locale et bienveillante")}
      text={t("Une plateforme pensée pour les passionnés de sport, en extérieur comme en salle. Rejoindre {{brand}}, c'est faire partie d'une communauté engagée et active.", { brand: brandName })}
    />
  );
}
