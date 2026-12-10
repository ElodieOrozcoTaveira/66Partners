import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { MAP_STYLE, maplibregl } from "../../lib/mapLibre";
import { coordinatesBounds } from "../../lib/mapGeometry";
import type { LngLat } from "../../lib/routes";
import "../RouteMap/RouteMap.scss";
import "./FollowMap.scss";

interface FollowMapProps {
  coordinates: LngLat[];
  color: string;
  /** Position du membre, ou null tant qu'elle n'est pas connue. */
  position: LngLat | null;
  /** La carte suit la position (désactivé dès que le membre la déplace). */
  follow: boolean;
  onFollowChange: (follow: boolean) => void;
}

/** Carte plein écran du suivi : tracé, départ, position du membre. */
export default function FollowMap({ coordinates, color, position, follow, onFollowChange }: FollowMapProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const userMarkerRef = useRef<maplibregl.Marker | null>(null);
  const [ready, setReady] = useState(false);
  const onFollowChangeRef = useRef(onFollowChange);
  onFollowChangeRef.current = onFollowChange;

  useEffect(() => {
    const container = containerRef.current;
    if (!container || coordinates.length < 2) return;
    const map = new maplibregl.Map({
      container,
      style: MAP_STYLE,
      bounds: coordinatesBounds(coordinates),
      fitBoundsOptions: { padding: 48 },
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
    });
    map.touchZoomRotate.disableRotation();
    // Le membre déplace la carte : on arrête de la recentrer sur lui.
    map.on("dragstart", () => onFollowChangeRef.current(false));
    map.on("load", () => {
      map.addSource("route", {
        type: "geojson",
        data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates } },
      });
      map.addLayer({
        id: "route-casing",
        type: "line",
        source: "route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#ffffff", "line-width": 10 },
      });
      map.addLayer({
        id: "route-line",
        type: "line",
        source: "route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": color, "line-width": 6 },
      });
      setReady(true);
    });
    const startElement = document.createElement("span");
    startElement.className = "route-map__marker route-map__marker--start";
    startElement.textContent = t("D");
    const startMarker = new maplibregl.Marker({ element: startElement }).setLngLat(coordinates[0]!).addTo(map);

    const userElement = document.createElement("span");
    userElement.className = "follow-map__me";
    userElement.setAttribute("aria-label", t("Ma position"));
    userMarkerRef.current = new maplibregl.Marker({ element: userElement });

    mapRef.current = map;
    return () => {
      startMarker.remove();
      userMarkerRef.current?.remove();
      map.remove();
      mapRef.current = null;
      setReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coordinates]);

  useEffect(() => {
    const map = mapRef.current;
    const marker = userMarkerRef.current;
    if (!map || !marker || !ready || !position) return;
    marker.setLngLat(position);
    if (!marker.getElement().isConnected) marker.addTo(map);
    if (follow) map.easeTo({ center: position, zoom: Math.max(map.getZoom(), 16), duration: 600 });
  }, [position, follow, ready]);

  return <div ref={containerRef} className="route-map follow-map" aria-label={t("Carte du parcours")} />;
}
