import JoinCta from "../../JoinCta/JoinCta";
import { useBranding } from "../../../contexts/TerritoryContext";

export default function Prêt() {
  const { territoryOf } = useBranding();
  return (
    <JoinCta
      title={`Rejoins les sportifs ${territoryOf}`}
      text="C'est gratuit, et ta prochaine sortie est peut-être déjà en ligne."
    />
  );
}
