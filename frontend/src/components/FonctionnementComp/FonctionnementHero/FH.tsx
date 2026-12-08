import PageHero from "../../PageHero/PageHero";
import { useBranding } from "../../../contexts/TerritoryContext";

import { useTranslation } from "react-i18next";
export default function FH() {
  const { t } = useTranslation();
  const { brandName } = useBranding();
  return (
    <PageHero
      eyebrow={t("Comment ça marche")}
      title={t("Bouger ensemble, en quelques étapes")}
      text={t("Rejoins la communauté {{brand}} et profite d'activités sportives près de chez toi.", { brand: brandName })}
    />
  );
}
