import PageHero from "../../PageHero/PageHero";
import { useBranding } from "../../../contexts/TerritoryContext";

import { useTranslation } from "react-i18next";
export default function HeroFaq() {
  const { t } = useTranslation();
  const { brandName } = useBranding();
  return (
    <PageHero
      eyebrow={t("Aide")}
      title={t("Questions fréquentes")}
      text={t("Retrouve ici les réponses aux questions les plus fréquentes sur {{brand}}.", { brand: brandName })}
    />
  );
}
