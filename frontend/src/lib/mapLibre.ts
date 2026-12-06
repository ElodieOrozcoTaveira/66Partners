import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
// MapLibre 6 calcule la carte dans un fichier séparé (worker) : on le fait
// copier par Vite avec le site et on donne son adresse à MapLibre.
import mapWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

// Fonds de carte vectoriels OpenFreeMap (gratuits, sans clé ni cookies),
// avec un style aux couleurs du site : public/map/style-66.json, dérivé du
// style « positron » (couleurs « nature ») + relief ombré à partir des
// altitudes libres « Terrain Tiles » (Mapzen, hébergées par AWS).
export const MAP_STYLE =
  (import.meta.env.VITE_MAP_STYLE_URL as string | undefined) || "/map/style-66.json";

maplibregl.setWorkerUrl(mapWorkerUrl);

export { maplibregl };
