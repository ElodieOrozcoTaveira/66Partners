import { useTranslation } from "react-i18next";
import { ArrowDownRight, ArrowUpRight, Clock, Mountain, Ruler } from "lucide-react";
import {
  formatDuration,
  formatKm,
  formatMeters,
  instructionText,
  TERRAIN_LABELS,
  type RouteInstruction,
  type RouteTerrain,
} from "../../lib/routes";
import "../../pages/DetailParcours/DetailParcours.scss";

const TERRAIN_ORDER: (keyof RouteTerrain)[] = ["paved", "unpaved", "path", "unknown"];
const TERRAIN_COLORS: Record<keyof RouteTerrain, string> = {
  paved: "#6B7280",
  unpaved: "#C08A4B",
  path: "#4C9A57",
  unknown: "#D9D4CB",
};

interface RouteStatsProps {
  distanceM: number;
  ascentM: number | null;
  descentM: number | null;
  estimatedDurationMin: number | null;
  minAltitudeM: number | null;
  maxAltitudeM: number | null;
}

/** Chiffres clés d'un parcours (fiche, générateur). */
export function RouteStats(props: RouteStatsProps) {
  const { t } = useTranslation();
  return (
    <dl className="detailparcours-page__stats">
      <div>
        <dt><Ruler size={15} /> {t("Distance")}</dt>
        <dd>{formatKm(props.distanceM)}</dd>
      </div>
      <div>
        <dt><ArrowUpRight size={15} /> {t("Dénivelé +")}</dt>
        <dd>{props.ascentM !== null ? formatMeters(props.ascentM) : t("Non disponible")}</dd>
      </div>
      <div>
        <dt><ArrowDownRight size={15} /> {t("Dénivelé −")}</dt>
        <dd>{props.descentM !== null ? formatMeters(props.descentM) : t("Non disponible")}</dd>
      </div>
      <div>
        <dt><Clock size={15} /> {t("Durée indicative")}</dt>
        <dd>
          {props.estimatedDurationMin !== null ? `≈ ${formatDuration(props.estimatedDurationMin)}` : t("Non disponible")}
        </dd>
      </div>
      {props.minAltitudeM !== null && props.maxAltitudeM !== null && (
        <div>
          <dt><Mountain size={15} /> {t("Altitude")}</dt>
          <dd>
            {props.minAltitudeM} – {formatMeters(props.maxAltitudeM)}
          </dd>
        </div>
      )}
    </dl>
  );
}

/** Répartition du terrain (barre + légende) ; rien si le terrain est inconnu. */
export function RouteTerrainBar({ terrain }: { terrain: RouteTerrain | null }) {
  const { t } = useTranslation();
  if (!terrain || terrain.unknown >= 100) return null;
  const keys = TERRAIN_ORDER.filter((key) => terrain[key] > 0);
  return (
    <>
      <div className="detailparcours-page__terrain-bar" aria-hidden="true">
        {keys.map((key) => (
          <span key={key} style={{ width: `${terrain[key]}%`, background: TERRAIN_COLORS[key] }} />
        ))}
      </div>
      <ul className="detailparcours-page__terrain-legend">
        {keys.map((key) => (
          <li key={key}>
            <span style={{ background: TERRAIN_COLORS[key] }} />
            {t(TERRAIN_LABELS[key])} · {terrain[key]} %
          </li>
        ))}
      </ul>
    </>
  );
}

/** Étapes de guidage (parcours générés), repliées par défaut. */
export function RouteInstructions({ instructions }: { instructions: RouteInstruction[] }) {
  const { t } = useTranslation();
  if (instructions.length === 0) return null;
  return (
    <details className="detailparcours-page__steps">
      <summary>{t("Itinéraire pas à pas ({{count}} étapes)", { count: instructions.length })}</summary>
      <ol>
        {instructions.map((instruction, index) => (
          <li key={`${instruction.at}-${index}`}>
            <span>{instructionText(instruction)}</span>
            {instruction.distanceM > 0 && (
              <span className="detailparcours-page__steps-distance">
                {instruction.distanceM >= 1000 ? formatKm(instruction.distanceM) : formatMeters(instruction.distanceM)}
              </span>
            )}
          </li>
        ))}
      </ol>
    </details>
  );
}
