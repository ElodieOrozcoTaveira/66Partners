import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Download, ExternalLink, Info, Upload, X } from "lucide-react";
import { downloadGpx } from "../../lib/routes";
import "./RouteExport.scss";

interface RouteExportProps {
  /** /api/routes/:id/gpx ou /api/routes/generations/:id/gpx */
  gpxPath: string;
  gpxParams?: Record<string, string>;
}

// Page d'accueil connectée de Strava (le menu « Mes itinéraires » y mène).
// Strava ne publie pas d'adresse directe pour l'import d'un fichier GPX.
const STRAVA_URL = "https://www.strava.com/dashboard";

/**
 * Export d'un parcours : fichier GPX (montres, applis) et import guidé dans
 * Strava. L'API Strava ne permet pas de créer un itinéraire à la place du
 * membre : l'import se fait sur le site Strava, en quelques clics.
 */
export default function RouteExport({ gpxPath, gpxParams }: RouteExportProps) {
  const { t } = useTranslation();
  const [isDownloading, setIsDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);

  async function download(thenGuide: boolean) {
    setIsDownloading(true);
    setError(null);
    try {
      await downloadGpx(gpxPath, gpxParams);
      if (thenGuide) setGuideOpen(true);
    } catch {
      setError(t("Impossible de télécharger le fichier GPX."));
    } finally {
      setIsDownloading(false);
    }
  }

  return (
    <div className="route-export">
      <div className="route-export__buttons">
        <button
          type="button"
          className="route-export__button route-export__button--strava"
          disabled={isDownloading}
          onClick={() => void download(true)}
        >
          <Upload size={16} />
          {t("Utiliser dans Strava")}
        </button>
        <button
          type="button"
          className="route-export__button"
          disabled={isDownloading}
          onClick={() => void download(false)}
        >
          <Download size={16} />
          {t("Télécharger le GPX")}
        </button>
      </div>
      <p className="route-export__hint">
        {t("Le fichier GPX s'ouvre aussi sur une montre GPS ou dans une appli de navigation.")}
      </p>
      {error && <p className="route-export__error" role="alert">{error}</p>}

      {guideOpen && (
        <div className="route-export__guide" role="region" aria-label={t("Importer dans Strava")}>
          <div className="route-export__guide-head">
            <strong>{t("Importer dans Strava")}</strong>
            <button type="button" aria-label={t("Fermer")} onClick={() => setGuideOpen(false)}>
              <X size={16} />
            </button>
          </div>
          <ol>
            <li>{t("Le fichier GPX vient d'être téléchargé sur ton appareil.")}</li>
            <li>
              {t("Sur le site Strava (plus simple depuis un ordinateur) : Tableau de bord › Mes itinéraires › Créer un itinéraire, puis le bouton d'import pour choisir le fichier.")}
            </li>
            <li>{t("Enregistre l'itinéraire : il apparaît ensuite dans tes itinéraires Strava, sur l'appli et les montres connectées.")}</li>
          </ol>
          <a className="route-export__button route-export__button--strava" href={STRAVA_URL} target="_blank" rel="noreferrer">
            <ExternalLink size={16} />
            {t("Ouvrir Strava")}
          </a>
          <p className="route-export__note">
            <Info size={14} />
            {t("Strava ne permet pas aux autres applications de créer un itinéraire à ta place : cette étape se fait sur leur site.")}
          </p>
        </div>
      )}
    </div>
  );
}
