import { useEffect, useRef, useState } from "react";
import type { LngLat } from "../../lib/routes";

// Fond « Plan IGN » de la Géoplateforme : tuiles raster libres (Licence Ouverte
// Etalab 2.0, mention « © IGN » obligatoire), sans clé, couverture France.
const IGN_TILE_URL =
  "https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0" +
  "&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM_0_19&FORMAT=image/png";
const TILE = 256;
const MIN_ZOOM = 5;
const MAX_ZOOM = 17;
/** Taille visée de l'aperçu en pixels écran (96 px CSS sur écran 2x). */
const TARGET_PX = 192;
/** Marge autour du tracé, en part de sa plus grande dimension. */
const PAD = 0.14;

/** Web Mercator (celui des tuiles) : coordonnées monde à l'échelle 1 tuile = 256. */
function project([lon, lat]: LngLat): [number, number] {
  const sin = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return [
    ((lon + 180) / 360) * TILE,
    (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * TILE,
  ];
}

/** Ne charge le fond qu'à l'approche de l'écran (listes longues). */
function useNearScreen<T extends Element>() {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (near || !element) return;
    if (typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) setNear(true);
      },
      { rootMargin: "300px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [near]);
  return { ref, near };
}

/**
 * Aperçu d'un parcours : le tracé posé sur un extrait du Plan IGN, cadré sur
 * le parcours. Sans réseau ou hors couverture, le tracé reste lisible sur le
 * fond uni de la vignette.
 */
export default function RouteMapPreview({ coordinates, color }: { coordinates: LngLat[]; color: string }) {
  const { ref, near } = useNearScreen<SVGSVGElement>();
  if (coordinates.length < 2) return null;

  const world = coordinates.map(project);
  const xs = world.map(([x]) => x);
  const ys = world.map(([, y]) => y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const span0 = Math.max(maxX - minX, maxY - minY, 1e-9);
  const fitZoom = Math.log2(TARGET_PX / (span0 * (1 + 2 * PAD)));
  const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(fitZoom)));
  const scale = 2 ** zoom;
  // Côté du cadre en pixels du niveau de zoom choisi.
  const view = Math.max(span0 * scale * (1 + 2 * PAD), TILE * 0.4);
  // Origine du cadre : toutes les coordonnées SVG en sont décalées pour rester
  // petites (les navigateurs dessinent le SVG en simple précision).
  const originX = ((minX + maxX) / 2) * scale - view / 2;
  const originY = ((minY + maxY) / 2) * scale - view / 2;

  const tiles: { key: string; href: string; x: number; y: number }[] = [];
  if (near) {
    const count = 2 ** zoom;
    for (let row = Math.floor(originY / TILE); row <= Math.floor((originY + view) / TILE); row += 1) {
      for (let col = Math.floor(originX / TILE); col <= Math.floor((originX + view) / TILE); col += 1) {
        if (row < 0 || row >= count || col < 0 || col >= count) continue;
        tiles.push({
          key: `${zoom}/${col}/${row}`,
          href: `${IGN_TILE_URL}&TILEMATRIX=${zoom}&TILECOL=${col}&TILEROW=${row}`,
          x: col * TILE - originX,
          y: row * TILE - originY,
        });
      }
    }
  }

  const points = world.map(([x, y]) => [x * scale - originX, y * scale - originY] as const);
  const path = points.map(([x, y], index) => `${index ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`).join("");
  const [startX, startY] = points[0]!;
  const stroke = view * 0.04;

  return (
    <svg
      ref={ref}
      className="route-map-preview"
      viewBox={`0 0 ${view.toFixed(2)} ${view.toFixed(2)}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      {tiles.map((tile) => (
        // +0.5 : évite un fin liseré entre deux tuiles mises à l'échelle.
        <image key={tile.key} href={tile.href} x={tile.x} y={tile.y} width={TILE + 0.5} height={TILE + 0.5} />
      ))}
      {/* Voile clair : la carte reste lisible sans voler la vedette au tracé. */}
      {tiles.length > 0 && <rect width={view} height={view} fill="#ffffff" opacity={0.28} />}
      <path d={path} fill="none" stroke="#ffffff" strokeWidth={stroke * 1.9} strokeLinecap="round" strokeLinejoin="round" />
      <path d={path} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={startX} cy={startY} r={stroke * 1.4} fill="#ffffff" stroke={color} strokeWidth={stroke * 0.7} />
    </svg>
  );
}
