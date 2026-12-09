import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FilterSpecification, GeoJSONSource, MapLayerMouseEvent } from "maplibre-gl";
import { LocateFixed, X } from "lucide-react";
import type { Coordinates } from "../../lib/geo";
import { MAP_STYLE, maplibregl } from "../../lib/mapLibre";
import { brandColor, radiusBounds, radiusPolygon } from "../../lib/mapGeometry";
import { getSportVisual } from "../../lib/sportVisuals";
import type { RouteSummary } from "../../lib/routes";
import RouteCard from "../RouteCard/RouteCard";
// Même habillage que la carte des activités (cadre, bouton, fiche du bas).
import "../ActivitiesMap/ActivitiesMap.scss";

interface RoutesMapProps {
  routes: RouteSummary[];
  center: Coordinates;
  radiusKm: number;
  /** Demande la position du membre ; la recherche se recentre alors dessus. */
  onLocate: () => void;
  locating: boolean;
}

const ROUTES_SOURCE = "routes";
const SEARCH_SOURCE = "search-radius";

/** Carte de l'onglet Parcours : tracés, départs, rayon ; fiche en bas au clic. */
export default function RoutesMap({ routes, center, radiusKm, onLocate, locating }: RoutesMapProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [styleReady, setStyleReady] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = routes.find((route) => route.id === selectedId) ?? null;

  const routesData = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: "FeatureCollection",
      features: routes.flatMap((route) => {
        const color = getSportVisual(route.sports[0]?.name ?? "").color;
        const properties = { id: route.id, color };
        return [
          { type: "Feature", properties, geometry: { type: "LineString", coordinates: route.preview } },
          { type: "Feature", properties, geometry: { type: "Point", coordinates: route.start } },
        ];
      }),
    }),
    [routes],
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const map = new maplibregl.Map({
      container,
      style: MAP_STYLE,
      bounds: radiusBounds(center, radiusKm),
      fitBoundsOptions: { padding: 20 },
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
    });
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.on("load", () => {
      const color = brandColor();
      map.addSource(SEARCH_SOURCE, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: "search-radius-line",
        type: "line",
        source: SEARCH_SOURCE,
        paint: { "line-color": color, "line-width": 1.5, "line-opacity": 0.6, "line-dasharray": [2, 2] },
      });

      map.addSource(ROUTES_SOURCE, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      const isLine: FilterSpecification = ["==", ["geometry-type"], "LineString"];
      const isPoint: FilterSpecification = ["==", ["geometry-type"], "Point"];
      // Liseré blanc sous les tracés, pour qu'ils restent lisibles sur le relief.
      map.addLayer({
        id: "routes-casing",
        type: "line",
        source: ROUTES_SOURCE,
        filter: isLine,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#ffffff", "line-width": 5.5, "line-opacity": 0.9 },
      });
      map.addLayer({
        id: "routes-line",
        type: "line",
        source: ROUTES_SOURCE,
        filter: isLine,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": ["get", "color"], "line-width": 3 },
      });
      map.addLayer({
        id: "routes-selected",
        type: "line",
        source: ROUTES_SOURCE,
        filter: ["all", ["==", ["geometry-type"], "LineString"], ["==", ["get", "id"], ""]],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": ["get", "color"], "line-width": 6 },
      });
      // Zone de clic plus large que le trait (doigt sur téléphone).
      map.addLayer({
        id: "routes-hit",
        type: "line",
        source: ROUTES_SOURCE,
        filter: isLine,
        paint: { "line-color": "#000000", "line-width": 18, "line-opacity": 0 },
      });
      map.addLayer({
        id: "routes-start",
        type: "circle",
        source: ROUTES_SOURCE,
        filter: isPoint,
        paint: {
          "circle-radius": 6,
          "circle-color": ["get", "color"],
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2.5,
        },
      });

      const select = (event: MapLayerMouseEvent) => {
        const id = event.features?.[0]?.properties?.id as string | undefined;
        if (id) setSelectedId(id);
      };
      for (const layer of ["routes-hit", "routes-start"]) {
        map.on("click", layer, select);
        map.on("mouseenter", layer, () => (map.getCanvas().style.cursor = "pointer"));
        map.on("mouseleave", layer, () => (map.getCanvas().style.cursor = ""));
      }
      map.on("click", (event) => {
        const hits = map.queryRenderedFeatures(event.point, { layers: ["routes-hit", "routes-start"] });
        if (hits.length === 0) setSelectedId(null);
      });
      setStyleReady(true);
    });
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      setStyleReady(false);
    };
    // Carte créée une seule fois ; données et cadrage suivent dans les effets suivants.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReady) return;
    (map.getSource(ROUTES_SOURCE) as GeoJSONSource).setData(routesData);
  }, [routesData, styleReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReady) return;
    map.setFilter("routes-selected", [
      "all",
      ["==", ["geometry-type"], "LineString"],
      ["==", ["get", "id"], selectedId ?? ""],
    ]);
  }, [selectedId, styleReady]);

  // Rayon de recherche et cadrage.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReady) return;
    (map.getSource(SEARCH_SOURCE) as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: [radiusPolygon(center, radiusKm)],
    });
    map.fitBounds(radiusBounds(center, radiusKm), { padding: 20, duration: 600 });
  }, [center.latitude, center.longitude, radiusKm, styleReady]);

  useEffect(() => {
    if (selectedId && !routes.some((route) => route.id === selectedId)) setSelectedId(null);
  }, [routes, selectedId]);

  return (
    <div className="activities-map">
      <div ref={containerRef} className="activities-map__canvas" aria-label={t("Carte des parcours")} />

      <button
        type="button"
        className="activities-map__locate"
        onClick={onLocate}
        disabled={locating}
        aria-label={t("Me localiser")}
        title={t("Me localiser")}
      >
        <LocateFixed size={19} strokeWidth={2.4} />
      </button>

      {routes.length === 0 && (
        <p className="activities-map__notice">{t("Aucun parcours à afficher pour ces critères.")}</p>
      )}

      {selected && (
        <div className="activities-map__sheet">
          <button
            type="button"
            className="activities-map__sheet-close"
            onClick={() => setSelectedId(null)}
            aria-label={t("Fermer")}
          >
            <X size={16} strokeWidth={2.6} />
          </button>
          <RouteCard route={selected} compact />
        </div>
      )}
    </div>
  );
}
