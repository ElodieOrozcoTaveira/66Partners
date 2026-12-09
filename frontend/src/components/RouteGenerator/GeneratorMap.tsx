import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { GeoJSONSource } from "maplibre-gl";
import { MAP_STYLE, maplibregl } from "../../lib/mapLibre";
import { coordinatesBounds } from "../../lib/mapGeometry";
import type { LngLat } from "../../lib/routes";
import "../RouteMap/RouteMap.scss";

interface GeneratorMapProps {
  /** Centre initial (départ choisi, sinon centre du territoire). */
  center: LngLat;
  start: LngLat | null;
  end: LngLat | null;
  route: LngLat[] | null;
  isLoop: boolean;
  color: string;
  highlight: LngLat | null;
  onPick: (point: LngLat) => void;
}

const ROUTE_SOURCE = "generated-route";
const HIGHLIGHT_SOURCE = "generated-highlight";

function markerElement(label: string, className: string): HTMLElement {
  const element = document.createElement("span");
  element.className = `route-map__marker ${className}`;
  element.textContent = label;
  return element;
}

const line = (coordinates: LngLat[] | null): GeoJSON.Feature | GeoJSON.FeatureCollection =>
  coordinates && coordinates.length > 1
    ? { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates } }
    : { type: "FeatureCollection", features: [] };

/** Carte du générateur : un appui place le départ (ou l'arrivée), le tracé calculé s'y affiche. */
export default function GeneratorMap({ center, start, end, route, isLoop, color, highlight, onPick }: GeneratorMapProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const startMarker = useRef<maplibregl.Marker | null>(null);
  const endMarker = useRef<maplibregl.Marker | null>(null);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  const [styleReady, setStyleReady] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const map = new maplibregl.Map({
      container,
      style: MAP_STYLE,
      center,
      zoom: 12,
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      cooperativeGestures: window.matchMedia("(pointer: coarse)").matches,
      locale: {
        "CooperativeGesturesHandler.WindowsHelpText": t("Utilise Ctrl + molette pour zoomer"),
        "CooperativeGesturesHandler.MacHelpText": t("Utilise ⌘ + molette pour zoomer"),
        "CooperativeGesturesHandler.MobileHelpText": t("Utilise deux doigts pour déplacer la carte"),
      },
    });
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.getCanvas().style.cursor = "crosshair";
    map.on("click", (event) => onPickRef.current([event.lngLat.lng, event.lngLat.lat]));

    map.on("load", () => {
      map.addSource(ROUTE_SOURCE, { type: "geojson", data: line(null) });
      map.addLayer({
        id: "generated-casing",
        type: "line",
        source: ROUTE_SOURCE,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#ffffff", "line-width": 8 },
      });
      map.addLayer({
        id: "generated-line",
        type: "line",
        source: ROUTE_SOURCE,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": color, "line-width": 4.5 },
      });
      map.addSource(HIGHLIGHT_SOURCE, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: "generated-highlight",
        type: "circle",
        source: HIGHLIGHT_SOURCE,
        paint: { "circle-radius": 7, "circle-color": color, "circle-stroke-color": "#ffffff", "circle-stroke-width": 3 },
      });
      setStyleReady(true);
    });

    mapRef.current = map;
    return () => {
      startMarker.current?.remove();
      endMarker.current?.remove();
      startMarker.current = null;
      endMarker.current = null;
      map.remove();
      mapRef.current = null;
      setStyleReady(false);
    };
    // Une seule carte ; les changements passent par les effets ci-dessous.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Tracé, couleur du sport, cadrage.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReady) return;
    (map.getSource(ROUTE_SOURCE) as GeoJSONSource).setData(line(route));
    map.setPaintProperty("generated-line", "line-color", color);
    map.setPaintProperty("generated-highlight", "circle-color", color);
    if (route && route.length > 1) {
      map.fitBounds(coordinatesBounds(route), {
        // En bas : place pour l'attribution de la carte, dépliée à l'ouverture.
        padding: { top: 40, right: 56, bottom: 72, left: 40 },
        duration: 600,
      });
    }
  }, [route, color, styleReady]);

  // Repères de départ et d'arrivée.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const routeEnd = route && !isLoop ? route[route.length - 1]! : null;
    const shownEnd = routeEnd ?? end;

    startMarker.current?.remove();
    startMarker.current = start
      ? new maplibregl.Marker({
          element: markerElement(isLoop && route ? t("D/A") : t("D"), "route-map__marker--start"),
        })
          .setLngLat(start)
          .addTo(map)
      : null;
    endMarker.current?.remove();
    endMarker.current = shownEnd
      ? new maplibregl.Marker({ element: markerElement(t("A"), "route-map__marker--end") }).setLngLat(shownEnd).addTo(map)
      : null;

    if (start && !route) map.easeTo({ center: start, duration: 500 });
  }, [start, end, route, isLoop, t]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReady) return;
    (map.getSource(HIGHLIGHT_SOURCE) as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: highlight ? [{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: highlight } }] : [],
    });
  }, [highlight, styleReady]);

  return <div ref={containerRef} className="route-map" aria-label={t("Carte : touche pour placer le départ")} />;
}
