import { useTranslation } from "react-i18next";
import { ArrowUp } from "lucide-react";
import "./Fleche.scss";

export default function Fleche() {
  const { t } = useTranslation();
  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <button
      type="button"
      className="btn-scrolltop"
      aria-label={t("Remonter en haut")}
      onClick={scrollToTop}
    >
      <ArrowUp />
    </button>
  );
}
