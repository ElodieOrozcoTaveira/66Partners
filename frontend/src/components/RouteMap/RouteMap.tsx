import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { GeoJSONSource } from "maplibre-gl";
import { MAP_STYLE, maplibregl } from "../../lib/mapLibre";
import { coordinatesBounds } from "../../lib/mapGeometry";
import type { LngLat } from "../../lib/routes";
import "./RouteMap.scss";

interface RouteMapProps {
  coordinates: LngLat[];
  color: string;
  isLoop: boolean;
  /** Point à repérer sur le tracé (survol du profil), ou null. */
  highlight: LngLat | null;
}

const ROUTE_SOURCE = "route";
const HIGHLIGHT_SOURCE = "route-highlight";

function markerElement(label: string, className: string): HTMLElement {
  const element = document.createElement("span");
  element.className = `route-map__marker ${className}`;
  element.textContent = label;
  return element;
}

/** Tracé complet d'un parcours (fiche), cadré sur le parcours. */
export default function RouteMap({ coordinates, color, isLoop, highlight }: RouteMapProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [styleReady, setStyleReady] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || coordinates.length < 2) return;
    const map = new maplibregl.Map({
      container,
      style: MAP_STYLE,
      bounds: coordinatesBounds(coordinates),
      fitBoundsOptions: { padding: 36 },
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      // Une main sur téléphone fait défiler la page ; deux doigts déplacent la carte.
      cooperativeGestures: window.matchMedia("(pointer: coarse)").matches,
      locale: {
        "CooperativeGesturesHandler.WindowsHelpText": t("Utilise Ctrl + molette pour zoomer"),
        "CooperativeGesturesHandler.MacHelpText": t("Utilise ⌘ + molette pour zoomer"),
        "CooperativeGesturesHandler.MobileHelpText": t("Utilise deux doigts pour déplacer la carte"),
      },
    });
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

    map.on("load", () => {
      map.addSource(ROUTE_SOURCE, {
        type: "geojson",
        data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates } },
      });
      map.addLayer({
        id: "route-casing",
        type: "line",
        source: ROUTE_SOURCE,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#ffffff", "line-width": 8 },
      });
      map.addLayer({
        id: "route-line",
        type: "line",
        source: ROUTE_SOURCE,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": color, "line-width": 4.5 },
      });
      map.addSource(HIGHLIGHT_SOURCE, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: "route-highlight",
        type: "circle",
        source: HIGHLIGHT_SOURCE,
        paint: {
          "circle-radius": 7,
          "circle-color": color,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 3,
        },
      });
      setStyleReady(true);
    });

    const start = coordinates[0]!;
    const end = coordinates[coordinates.length - 1]!;
    const markers = [
      new maplibregl.Marker({ element: markerElement(isLoop ? t("D/A") : t("D"), "route-map__marker--start") })
        .setLngLat(start)
        .addTo(map),
    ];
    if (!isLoop) {
      markers.push(
        new maplibregl.Marker({ element: markerElement(t("A"), "route-map__marker--end") }).setLngLat(end).addTo(map),
      );
    }

    mapRef.current = map;
    return () => {
      markers.forEach((marker) => marker.remove());
      map.remove();
      mapRef.current = null;
      setStyleReady(false);
    };
    // Une carte par parcours (la fiche change de parcours en changeant de page).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coordinates]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReady) return;
    (map.getSource(HIGHLIGHT_SOURCE) as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: highlight ? [{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: highlight } }] : [],
    });
  }, [highlight, styleReady]);

  return <div ref={containerRef} className="route-map" aria-label={t("Carte du parcours")} />;
}
