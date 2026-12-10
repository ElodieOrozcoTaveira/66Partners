import type { LngLat } from "../db/schema.js";

/**
 * Fichier GPX 1.1 d'un parcours (trace unique). Lisible par Strava (import
 * d'itinéraire sur strava.com), les montres GPS, Komoot, OsmAnd…
 * Pas d'altitude par point : le tracé est stocké en 2D, et les applications
 * recalculent l'altitude de leur côté.
 */

const escapeXml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

export interface GpxInput {
  name: string;
  description?: string | null;
  coordinates: LngLat[];
  /** Mention de la source, reprise dans les métadonnées (licence ODbL). */
  attribution: string;
  /** Lien vers la fiche du parcours sur le site. */
  link?: string | null;
}

export function buildGpx({ name, description, coordinates, attribution, link }: GpxInput): string {
  const points = coordinates
    .map(([lon, lat]) => `      <trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}"/>`)
    .join("\n");
  const desc = [description?.trim(), attribution].filter(Boolean).join("\n\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="66Partners" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>${escapeXml(name)}</name>
    <desc>${escapeXml(desc)}</desc>
    <copyright author="OpenStreetMap contributors">
      <license>https://opendatacommons.org/licenses/odbl/</license>
    </copyright>${link ? `\n    <link href="${escapeXml(link)}"/>` : ""}
  </metadata>
  <trk>
    <name>${escapeXml(name)}</name>
    <trkseg>
${points}
    </trkseg>
  </trk>
</gpx>
`;
}

/** Nom de fichier sûr : « Boucle de 7,7 km à Perpignan » → « boucle-de-7-7-km-a-perpignan.gpx ». */
export function gpxFileName(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return `${slug || "parcours"}.gpx`;
}

/** Point enregistré pendant une sortie : [longitude, latitude, secondes Unix, altitude ou null]. */
export type RecordedPoint = [number, number, number, number | null];

/**
 * GPX d'une sortie réellement enregistrée (horodatée), pour Strava : un
 * segment par reprise après une pause. Rien de la source du parcours : c'est
 * la trace GPS du membre.
 */
export function buildRecordingGpx({ name, segments }: { name: string; segments: RecordedPoint[][] }): string {
  const body = segments
    .map((segment) => {
      const points = segment
        .map(([lon, lat, time, elevation]) => {
          const ele = elevation === null ? "" : `<ele>${elevation.toFixed(1)}</ele>`;
          return `      <trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}">${ele}<time>${new Date(time * 1000).toISOString()}</time></trkpt>`;
        })
        .join("\n");
      return `    <trkseg>\n${points}\n    </trkseg>`;
    })
    .join("\n");
  const start = new Date(segments[0]![0]![2] * 1000).toISOString();
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="66Partners" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>${escapeXml(name)}</name>
    <time>${start}</time>
  </metadata>
  <trk>
    <name>${escapeXml(name)}</name>
${body}
  </trk>
</gpx>
`;
}
