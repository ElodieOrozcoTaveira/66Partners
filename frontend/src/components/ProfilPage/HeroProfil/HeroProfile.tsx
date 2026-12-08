import { useRef, useState, type ChangeEvent } from "react";
import { Camera, Pencil } from "lucide-react";
import { useAuth, type User } from "../../../contexts/AuthContext";
import api from "../../../lib/axios";
import ImageCropModal from "../ImageCropModal/ImageCropModal";
import Hamburger from "../../BurgerComponent/Hamburger/Hamburger";
import "./HeroProfile.scss";
import { useBranding, useTerritory } from "../../../contexts/TerritoryContext";
import { useTerritoryAvatar } from "../../../hooks/useTerritoryAvatar";
import ModaleEditProfil from "../ModaleEditProfil/ModaleEditProfil";
import { toast } from "../../../lib/toast";

import { useTranslation } from "react-i18next";
interface HeroProfileProps {
  user: Pick<User, "avatar" | "pseudo" | "coverPhoto"> | null;
  isOwnProfile?: boolean;
  /** Territoire principal du membre (son avatar par défaut). Sur son propre
   *  profil, déduit de ses territoires. */
  territoryCode?: string | null;
}

type CropTarget = "avatar" | "cover";

const CROP_CONFIG: Record<
  CropTarget,
  {
    aspect: number;
    cropShape: "round" | "rect";
    outputSize: { width: number; height: number };
    title: string;
  }
> = {
  avatar: {
    aspect: 1,
    cropShape: "round",
    outputSize: { width: 400, height: 400 },
    title: "Recadrer la photo de profil",
  },
  cover: {
    aspect: 3,
    cropShape: "rect",
    outputSize: { width: 1200, height: 400 },
    title: "Recadrer la photo de couverture",
  },
};

export default function HeroProfile({ user, isOwnProfile = true, territoryCode }: HeroProfileProps) {
  const { t } = useTranslation();
  const { asset } = useBranding();
  const { territories } = useTerritory();
  const territoryAvatar = useTerritoryAvatar();
  const [isEditOpen, setIsEditOpen] = useState(false);
  const ownTerritoryCode = territories.find((territory) => territory.isDefault)?.code;
  const { refreshUser } = useAuth();
  const avatarInputRef = useRef<HTMLInputElement>(null);
  // Modification de la photo de couverture désactivée pour l'instant (cf. plus bas).
  // const coverInputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState<CropTarget | null>(null);
  const [pendingCrop, setPendingCrop] = useState<{ target: CropTarget; src: string } | null>(
    null,
  );

  // Sans photo : l'avatar du territoire du membre, pas celui du territoire
  // affiché à l'écran.
  const avatarSrc =
    user?.avatar || territoryAvatar(isOwnProfile ? ownTerritoryCode : territoryCode);
  const coverSrc = user?.coverPhoto || asset("cover");
  // Le cadrage "center" reste la seule option sûre pour une photo perso (on
  // ne sait pas où se trouve le sujet) : le recadrage spécifique laptop/desktop
  // (pic du Canigou + mer, sans le logo) ne s'applique qu'à la couverture par
  // défaut, dont la composition est connue.
  const hasDefaultCover = !user?.coverPhoto;

  function handleFileChange(event: ChangeEvent<HTMLInputElement>, target: CropTarget) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setPendingCrop({ target, src: URL.createObjectURL(file) });
  }

  function closeCropModal() {
    if (pendingCrop) URL.revokeObjectURL(pendingCrop.src);
    setPendingCrop(null);
  }

  async function handleCropValidate(blob: Blob) {
    if (!pendingCrop) return;
    const { target } = pendingCrop;
    const endpoint =
      target === "avatar" ? "/api/users/me/avatar" : "/api/users/me/cover-photo";
    const formData = new FormData();
    formData.append("file", blob, `${target}.jpg`);

    setIsUploading(target);
    try {
      await api.post(endpoint, formData, {
        headers: { "Content-Type": undefined },
      });
      await refreshUser();
      closeCropModal();
    } catch (error) {
      console.error(
        `Impossible d'envoyer la photo (${target})`,
        error instanceof Error ? error.message : "Erreur inconnue",
      );
      toast.error(t("La photo n'a pas pu être envoyée."));
    } finally {
      setIsUploading(null);
    }
  }

  return (
    <>
    <section
      className={`hero-profile${hasDefaultCover ? " hero-profile--defaultCover" : ""}`}
      style={coverSrc ? { backgroundImage: `url(${coverSrc})` } : undefined}
    >
      <div className="hero-profile__menu">
        <Hamburger />
      </div>

      {/*
        Modification de la photo de couverture désactivée pour l'instant.
        Décommenter ce bloc (+ `coverInputRef` plus haut) pour la réactiver.

        {isOwnProfile && (
          <>
            <button
              type="button"
              className="hero-profile__coverEdit"
              onClick={() => coverInputRef.current?.click()}
              disabled={isUploading !== null}
              aria-label={t("Modifier la photo de couverture")}
            >
              <Camera size={15} strokeWidth={2.2} />
            </button>
            <input
              ref={coverInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => handleFileChange(event, "cover")}
            />
          </>
        )}
      */}

      {isOwnProfile && (
        <button
          type="button"
          className="hero-profile__edit"
          onClick={() => setIsEditOpen(true)}
          aria-label={t("Modifier le profil")}
          title={t("Modifier le profil")}
        >
          <Pencil size={14} strokeWidth={2.4} />
        </button>
      )}

      <div className="hero-profile__avatar-wrap">
        <img
          src={avatarSrc}
          alt={user ? t("Photo de profil de {{name}}", { name: user.pseudo }) : t("Photo de profil")}
          className="hero-profile__img"
        />
        {isOwnProfile && (
          <>
            <button
              type="button"
              className="hero-profile__avatarEdit"
              onClick={() => avatarInputRef.current?.click()}
              disabled={isUploading !== null}
              aria-label={t("Modifier la photo de profil")}
            >
              <Camera size={14} strokeWidth={2.2} />
            </button>
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => handleFileChange(event, "avatar")}
            />
          </>
        )}
      </div>

      <div className="hero-profile__content" />
    </section>

    {/*
      Espace sous la couverture : compense le chevauchement de la photo de
      profil, pour que le nom (TopProfile) ne se retrouve pas dessous. On
      modifie le profil avec le crayon, en bas à droite de la couverture.
    */}
    <div className="hero-profile__editRow" />

    {isOwnProfile && (
      <ModaleEditProfil isOpen={isEditOpen} onClose={() => setIsEditOpen(false)} />
    )}

    {pendingCrop && (
      <ImageCropModal
        imageSrc={pendingCrop.src}
        aspect={CROP_CONFIG[pendingCrop.target].aspect}
        cropShape={CROP_CONFIG[pendingCrop.target].cropShape}
        outputSize={CROP_CONFIG[pendingCrop.target].outputSize}
        title={t(CROP_CONFIG[pendingCrop.target].title)}
        isSaving={isUploading !== null}
        onCancel={closeCropModal}
        onValidate={handleCropValidate}
      />
    )}
    </>
  );
}
