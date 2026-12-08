import PageHero from "../../PageHero/PageHero";
import { useBranding } from "../../../contexts/TerritoryContext";

import { useTranslation } from "react-i18next";
export default function HeroSport() {
  const { t } = useTranslation();
  const { brandName, territoryIn, territoryName } = useBranding();
  return (
    <PageHero
      eyebrow={brandName}
      title={t("Sports")}
      text={t("Découvre toutes les activités disponibles {{in}} proposées par {{brand}}, et trouve ton partenaire.", { in: territoryIn, territory: territoryName, brand: brandName })}
    />
  );
}
