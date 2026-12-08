import { useTranslation } from "react-i18next";
import { PartyPopper, Share2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useBranding } from "../../../contexts/TerritoryContext";
import { toast } from "../../../lib/toast";

interface EtapeSuccesProps {
  title: string;
}

export default function EtapeSucces({ title }: EtapeSuccesProps) {
  const { t } = useTranslation();
  const { brandName } = useBranding();
  const navigate = useNavigate();

  async function handleShare() {
    const shareData = {
      title: brandName,
      text: t("Rejoins-moi pour « {{title}} » sur {{brand}} !", { title, brand: brandName }),
    };

    if (navigator.share) {
      try {
        await navigator.share(shareData);
      } catch {
        /* partage annulé par l'utilisateur */
      }
      return;
    }

    try {
      await navigator.clipboard.writeText(shareData.text);
      toast.success(t("Le message a été copié dans le presse-papiers."));
    } catch {
      toast.error(t("Impossible de partager l'activité pour le moment."));
    }
  }

  return (
    <div className="etape-succes">
      <div className="etape-succes__icon">
        <PartyPopper size={44} strokeWidth={1.8} />
      </div>

      <h1 className="etape-succes__title">{t("Ton activité est créée !")}</h1>
      <p className="etape-succes__subtitle">
        {t("Les participants seront notifiés et pourront te rejoindre.")}
      </p>

      <div className="etape-succes__actions">
        <button
          type="button"
          className="etape-succes__btn etape-succes__btn--primary"
          onClick={() => navigate("/mesactivités", { state: { tab: "CREEES" } })}
        >
          {t("Voir mon activité")}
        </button>
        <button
          type="button"
          className="etape-succes__btn etape-succes__btn--ghost"
          onClick={handleShare}
        >
          <Share2 size={16} />
          {t("Partager l'activité")}
        </button>
      </div>
    </div>
  );
}
