import JoinCta from "../../JoinCta/JoinCta";
import { useBranding } from "../../../contexts/TerritoryContext";

import { useTranslation } from "react-i18next";
export default function Prêt() {
  const { t } = useTranslation();
  const { territoryOf, territoryName } = useBranding();
  return (
    <JoinCta
      title={t("Rejoins les sportifs {{of}}", { of: territoryOf, territory: territoryName })}
      text={t("C'est gratuit, et ta prochaine sortie est peut-être déjà en ligne.")}
    />
  );
}
