import type { LngLat, RouteInstruction } from "./routes";

/**
 * Suivi d'un parcours (« Suivre ce parcours ») : où en est le membre sur le
 * tracé, à quelle distance il en est, et quelle est la prochaine indication.
 * Calculs en projection locale (équirectangulaire), assez précise à l'échelle
 * d'un parcours.
 */

const EARTH_RADIUS_M = 6_371_008.8;
const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

export function distanceM([lon1, lat1]: LngLat, [lon2, lat2]: LngLat): number {
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Distance cumulée (m) au début de chaque point du tracé. */
export function cumulativeDistances(coordinates: LngLat[]): number[] {
  const cumulative = [0];
  for (let i = 1; i < coordinates.length; i++) {
    cumulative.push(cumulative[i - 1]! + distanceM(coordinates[i - 1]!, coordinates[i]!));
  }
  return cumulative;
}

export interface TrackPosition {
  /** Distance parcourue le long du tracé jusqu'au point le plus proche (m). */
  alongM: number;
  /** Écart entre la position et le tracé (m). */
  offRouteM: number;
}

function projectOnSegment(point: LngLat, a: LngLat, b: LngLat): { ratio: number; distance: number } {
  const scale = Math.cos(toRadians(point[1]));
  const ax = a[0] * scale, ay = a[1];
  const bx = b[0] * scale, by = b[1];
  const px = point[0] * scale, py = point[1];
  const dx = bx - ax, dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const ratio = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared));
  const x = ax + ratio * dx, y = ay + ratio * dy;
  const distance = Math.hypot(px - x, py - y) * (Math.PI / 180) * EARTH_RADIUS_M;
  return { ratio, distance };
}

/** Fenêtre de recherche autour de la dernière position connue sur le tracé. */
const SEARCH_BEHIND_M = 150;
const SEARCH_AHEAD_M = 1_500;
/** Au-delà de cet écart dans la fenêtre, on cherche sur tout le tracé. */
const RELOCATE_M = 80;

/**
 * Position sur le tracé. Sur un aller-retour ou une boucle qui repasse au
 * même endroit, on cherche d'abord près de la dernière position connue
 * (`previousAlongM`) pour ne pas « sauter » à l'autre passage.
 */
export function locateOnTrack(
  point: LngLat,
  coordinates: LngLat[],
  cumulative: number[],
  previousAlongM: number | null,
): TrackPosition {
  const search = (from: number, to: number) => {
    let best: TrackPosition = { alongM: 0, offRouteM: Infinity };
    for (let i = 0; i < coordinates.length - 1; i++) {
      if (cumulative[i + 1]! < from || cumulative[i]! > to) continue;
      const { ratio, distance } = projectOnSegment(point, coordinates[i]!, coordinates[i + 1]!);
      if (distance < best.offRouteM) {
        best = { alongM: cumulative[i]! + ratio * (cumulative[i + 1]! - cumulative[i]!), offRouteM: distance };
      }
    }
    return best;
  };
  if (previousAlongM !== null) {
    const near = search(previousAlongM - SEARCH_BEHIND_M, previousAlongM + SEARCH_AHEAD_M);
    if (near.offRouteM <= RELOCATE_M) return near;
  }
  return search(-Infinity, Infinity);
}

/** Prochaine indication de direction après la position (parcours générés). */
export function nextInstruction(
  instructions: RouteInstruction[],
  cumulative: number[],
  alongM: number,
): { instruction: RouteInstruction; inM: number } | null {
  for (const instruction of instructions) {
    const at = cumulative[Math.min(instruction.at, cumulative.length - 1)] ?? 0;
    // Le départ (type 11) n'est pas annoncé en route.
    if (instruction.type === 11) continue;
    if (at > alongM + 5) return { instruction, inM: at - alongM };
  }
  return null;
}

/** Point enregistré : [longitude, latitude, secondes Unix, altitude ou null]. */
export type RecordedPoint = [number, number, number, number | null];

export function recordedDistanceM(segments: RecordedPoint[][]): number {
  let total = 0;
  for (const segment of segments) {
    for (let i = 1; i < segment.length; i++) {
      total += distanceM([segment[i - 1]![0], segment[i - 1]![1]], [segment[i]![0], segment[i]![1]]);
    }
  }
  return total;
}

/** Temps en mouvement (s) : somme de la durée des segments (pauses exclues). */
export function recordedDurationS(segments: RecordedPoint[][]): number {
  return segments.reduce(
    (sum, segment) => sum + (segment.length > 1 ? segment[segment.length - 1]![2] - segment[0]![2] : 0),
    0,
  );
}

const escapeXml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** GPX de la sortie enregistrée, construit sur l'appareil (téléchargement). */
export function recordingGpx(name: string, segments: RecordedPoint[][]): string {
  const body = segments
    .filter((segment) => segment.length > 0)
    .map(
      (segment) =>
        `    <trkseg>\n${segment
          .map(
            ([lon, lat, time, elevation]) =>
              `      <trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}">${
                elevation === null ? "" : `<ele>${elevation.toFixed(1)}</ele>`
              }<time>${new Date(time * 1000).toISOString()}</time></trkpt>`,
          )
          .join("\n")}\n    </trkseg>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="66Partners" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>${escapeXml(name)}</name>
${body}
  </trk>
</gpx>
`;
}

/* ---------- Enregistrement en cours (gardé sur l'appareil) ---------- */

export interface StoredRecording {
  routeId: string;
  segments: RecordedPoint[][];
  /** En pause : le prochain point ouvrira un nouveau segment. */
  paused: boolean;
  startedAt: number;
}

const storageKey = (routeId: string) => `66partners-recording-${routeId}`;

export function loadRecording(routeId: string): StoredRecording | null {
  try {
    const raw = localStorage.getItem(storageKey(routeId));
    return raw ? (JSON.parse(raw) as StoredRecording) : null;
  } catch {
    return null;
  }
}

export function saveRecording(recording: StoredRecording): void {
  try {
    localStorage.setItem(storageKey(recording.routeId), JSON.stringify(recording));
  } catch {
    /* stockage plein : l'enregistrement continue en mémoire */
  }
}

export function clearRecording(routeId: string): void {
  localStorage.removeItem(storageKey(routeId));
}
