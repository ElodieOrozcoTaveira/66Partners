import PageHero from "../../PageHero/PageHero";

import { useTranslation } from "react-i18next";
export default function HeroComponent() {
  const { t } = useTranslation();
  return (
    <PageHero
      as="h2"
      eyebrow={t("Contact")}
      title={t("Une question ? Écris-nous.")}
      text={t("Une suggestion ou besoin d'aide ? Notre équipe est là pour t'accompagner et te répond dans les plus brefs délais.")}
    />
  );
}
