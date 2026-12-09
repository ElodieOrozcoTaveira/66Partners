import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatKm, formatMeters } from "../../lib/routes";
import "./ElevationProfile.scss";

interface ElevationProfileProps {
  /** [distance depuis le départ (m), altitude (m)] */
  profile: [number, number][];
  color: string;
  /** Distance survolée (m), ou null quand le pointeur quitte le graphique. */
  onHover?: (distanceM: number | null) => void;
}

/** Largeur de dessin par défaut, remplacée par la largeur réelle (texte à taille réelle). */
const DEFAULT_WIDTH = 640;
const HEIGHT = 190;
const PAD = { top: 14, right: 12, bottom: 26, left: 46 };

/** Graduations « rondes » entre min et max (pas de 1, 2 ou 5 × 10^n). */
function niceTicks(min: number, max: number, count: number): number[] {
  const span = max - min || 1;
  const raw = span / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((factor) => factor * power).find((value) => value >= raw) ?? raw;
  const ticks: number[] = [];
  for (let value = Math.ceil(min / step) * step; value <= max + 1e-9; value += step) ticks.push(value);
  return ticks;
}

/** Profil altimétrique (SVG) avec lecture au survol / au doigt. */
export default function ElevationProfile({ profile, color, onHover }: ElevationProfileProps) {
  const { t } = useTranslation();
  const svgRef = useRef<SVGSVGElement>(null);
  const figureRef = useRef<HTMLElement>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [WIDTH, setWidth] = useState(DEFAULT_WIDTH);

  useEffect(() => {
    const figure = figureRef.current;
    if (!figure) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(260, Math.round(entry.contentRect.width)));
    });
    observer.observe(figure);
    return () => observer.disconnect();
  }, []);

  const geometry = useMemo(() => {
    const totalM = profile[profile.length - 1]?.[0] ?? 0;
    const altitudes = profile.map(([, altitude]) => altitude);
    const rawMin = Math.min(...altitudes);
    const rawMax = Math.max(...altitudes);
    // Au moins 100 m d'amplitude : un parcours plat ne doit pas paraître accidenté.
    const padding = Math.max(10, (100 - (rawMax - rawMin)) / 2);
    const minAlt = Math.floor((rawMin - padding) / 10) * 10;
    const maxAlt = Math.ceil((rawMax + padding) / 10) * 10;
    const x = (distance: number) => PAD.left + (distance / (totalM || 1)) * (WIDTH - PAD.left - PAD.right);
    const y = (altitude: number) =>
      PAD.top + (1 - (altitude - minAlt) / (maxAlt - minAlt || 1)) * (HEIGHT - PAD.top - PAD.bottom);
    const line = profile.map(([distance, altitude], index) => `${index ? "L" : "M"}${x(distance).toFixed(1)} ${y(altitude).toFixed(1)}`).join("");
    const area = `${line}L${x(totalM).toFixed(1)} ${HEIGHT - PAD.bottom}L${PAD.left} ${HEIGHT - PAD.bottom}Z`;
    return {
      totalM,
      x,
      y,
      line,
      area,
      altTicks: niceTicks(minAlt, maxAlt, 4).filter((value) => value >= minAlt && value <= maxAlt),
      kmTicks: niceTicks(0, totalM / 1000, WIDTH < 420 ? 3 : 5),
    };
  }, [profile, WIDTH]);

  if (profile.length < 2) return null;

  function handlePointer(event: React.PointerEvent<SVGSVGElement>) {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const ratio = (event.clientX - rect.left) / rect.width;
    const distance = ((ratio * WIDTH - PAD.left) / (WIDTH - PAD.left - PAD.right)) * geometry.totalM;
    if (distance < 0 || distance > geometry.totalM) return;
    let nearest = 0;
    for (let index = 1; index < profile.length; index++) {
      if (Math.abs(profile[index]![0] - distance) < Math.abs(profile[nearest]![0] - distance)) nearest = index;
    }
    setHoverIndex(nearest);
    onHover?.(profile[nearest]![0]);
  }

  // Au doigt, le navigateur « quitte » le graphique dès que le doigt se lève :
  // la dernière lecture reste affichée. Seule la souris l'efface en sortant.
  function clearHover(event: React.PointerEvent<SVGSVGElement>) {
    if (event.pointerType !== "mouse") return;
    setHoverIndex(null);
    onHover?.(null);
  }

  const hovered = hoverIndex !== null ? profile[hoverIndex] : null;
  const gradientId = "elevation-gradient";

  return (
    <figure className="elevation-profile" ref={figureRef}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={t("Profil altimétrique")}
        onPointerMove={handlePointer}
        onPointerDown={handlePointer}
        onPointerLeave={clearHover}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.35} />
            <stop offset="100%" stopColor={color} stopOpacity={0.04} />
          </linearGradient>
        </defs>

        {geometry.altTicks.map((altitude) => (
          <g key={altitude}>
            <line
              x1={PAD.left}
              x2={WIDTH - PAD.right}
              y1={geometry.y(altitude)}
              y2={geometry.y(altitude)}
              className="elevation-profile__grid"
            />
            <text x={PAD.left - 6} y={geometry.y(altitude) + 4} className="elevation-profile__label" textAnchor="end">
              {altitude} m
            </text>
          </g>
        ))}
        {geometry.kmTicks.map((km) => (
          <text
            key={km}
            x={geometry.x(km * 1000)}
            y={HEIGHT - 8}
            className="elevation-profile__label"
            textAnchor="middle"
          >
            {km} km
          </text>
        ))}

        <path d={geometry.area} fill={`url(#${gradientId})`} />
        <path d={geometry.line} fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round" />

        {hovered && (
          <g>
            <line
              x1={geometry.x(hovered[0])}
              x2={geometry.x(hovered[0])}
              y1={PAD.top}
              y2={HEIGHT - PAD.bottom}
              className="elevation-profile__cursor"
            />
            <circle cx={geometry.x(hovered[0])} cy={geometry.y(hovered[1])} r={5} fill={color} stroke="#ffffff" strokeWidth={2} />
          </g>
        )}
      </svg>
      <figcaption className="elevation-profile__readout" aria-live="polite">
        {hovered
          ? `${formatKm(hovered[0])} · ${formatMeters(hovered[1])}`
          : t("Survole ou touche le profil pour lire l'altitude.")}
      </figcaption>
    </figure>
  );
}
