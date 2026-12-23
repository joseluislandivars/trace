"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import maplibregl from "maplibre-gl";
import { useEffect, useRef } from "react";
import { basemapStyle, type BasemapId } from "@/components/map/basemaps";
import type { Position } from "@/lib/geometry";

export type MapOverlayImage = {
  url: string;
  coordinates: [Position, Position, Position, Position];
};

export type MapFeatureCollection = {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    properties: {
      key: string;
      fid: number;
      row: number;
      col: number;
      selected: number;
      label: string;
    };
    geometry: {
      type: "Polygon";
      coordinates: Position[][];
    };
  }>;
};

type Props = {
  metric: boolean;
  basemap: BasemapId;
  image: MapOverlayImage | null;
  features: MapFeatureCollection;
  showLabels: boolean;
  fitKey: number;
  zoom: { dir: 1 | -1; n: number } | null;
  onSelect: (key: string | null) => void;
};

const EMPTY_FC: MapFeatureCollection = { type: "FeatureCollection", features: [] };

export function MapCanvas({ metric, basemap, image, features, showLabels, fitKey, zoom, onSelect }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const scaleRef = useRef<maplibregl.ScaleControl | null>(null);
  const onSelectRef = useRef(onSelect);
  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const map = new maplibregl.Map({
      container: el,
      style: basemapStyle(basemap),
      center: [-97.5611, 27.7786],
      zoom: 2,
      attributionControl: { compact: true },
    });
    const scale = new maplibregl.ScaleControl({ maxWidth: 120, unit: metric ? "metric" : "imperial" });
    map.addControl(scale, "bottom-left");
    scaleRef.current = scale;
    mapRef.current = map;

    const addLayers = () => {
      if (!map.getSource("trace-mosaic") && image) {
        map.addSource("trace-mosaic", {
          type: "image",
          url: image.url,
          coordinates: image.coordinates,
        });
        map.addLayer({
          id: "trace-mosaic-layer",
          type: "raster",
          source: "trace-mosaic",
          paint: { "raster-opacity": 1, "raster-fade-duration": 0 },
        });
      }
      if (!map.getSource("trace-boxes")) {
        map.addSource("trace-boxes", { type: "geojson", data: features });
        map.addLayer({
          id: "trace-boxes-fill",
          type: "fill",
          source: "trace-boxes",
          paint: {
            "fill-color": ["case", ["==", ["get", "selected"], 1], "#0071e3", "#0f766e"],
            "fill-opacity": ["case", ["==", ["get", "selected"], 1], 0.28, 0.14],
          },
        });
        map.addLayer({
          id: "trace-boxes-line",
          type: "line",
          source: "trace-boxes",
          paint: {
            "line-color": ["case", ["==", ["get", "selected"], 1], "#0071e3", "#14b8a6"],
            "line-width": ["case", ["==", ["get", "selected"], 1], 2.5, 1.75],
          },
        });
        map.addLayer({
          id: "trace-boxes-label",
          type: "symbol",
          source: "trace-boxes",
          layout: {
            "text-field": ["get", "label"],
            "text-size": 11,
            "text-allow-overlap": false,
            visibility: showLabels ? "visible" : "none",
          },
          paint: {
            "text-color": "#ffffff",
            "text-halo-color": "rgba(15, 23, 42, 0.85)",
            "text-halo-width": 1.4,
          },
        });
      }
    };

    map.on("load", addLayers);
    map.on("style.load", addLayers);
    map.on("click", (e) => {
      if (!map.getLayer("trace-boxes-fill")) return;
      const hits = map.queryRenderedFeatures(e.point, { layers: ["trace-boxes-fill"] });
      if (hits.length) {
        const key = hits[0].properties?.key;
        onSelectRef.current(typeof key === "string" ? key : null);
      } else {
        onSelectRef.current(null);
      }
    });
    map.on("mouseenter", "trace-boxes-fill", () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", "trace-boxes-fill", () => {
      map.getCanvas().style.cursor = "";
    });

    return () => {
      map.remove();
      mapRef.current = null;
      scaleRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setStyle(basemapStyle(basemap));
  }, [basemap]);

  useEffect(() => {
    scaleRef.current?.setUnit(metric ? "metric" : "imperial");
  }, [metric]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!zoom) return;
    if (zoom.dir === 1) map.zoomIn({ duration: 200 });
    else map.zoomOut({ duration: 200 });
  }, [zoom]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    const src = map.getSource("trace-mosaic") as maplibregl.ImageSource | undefined;
    if (!image) {
      if (map.getLayer("trace-mosaic-layer")) map.removeLayer("trace-mosaic-layer");
      if (src) map.removeSource("trace-mosaic");
      return;
    }
    if (src) {
      src.updateImage({ url: image.url, coordinates: image.coordinates });
    } else {
      const before = map.getLayer("trace-boxes-fill") ? "trace-boxes-fill" : undefined;
      map.addSource("trace-mosaic", { type: "image", url: image.url, coordinates: image.coordinates });
      map.addLayer(
        {
          id: "trace-mosaic-layer",
          type: "raster",
          source: "trace-mosaic",
          paint: { "raster-opacity": 1, "raster-fade-duration": 0 },
        },
        before,
      );
    }
  }, [image]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const src = map.getSource("trace-boxes") as maplibregl.GeoJSONSource | undefined;
    if (src) src.setData(features ?? EMPTY_FC);
  }, [features]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.getLayer("trace-boxes-label")) return;
    map.setLayoutProperty("trace-boxes-label", "visibility", showLabels ? "visible" : "none");
  }, [showLabels]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !fitKey) return;
    const pts: Position[] = [];
    if (image) pts.push(...image.coordinates);
    for (const f of features.features) {
      pts.push(...f.geometry.coordinates[0]);
    }
    if (!pts.length) return;
    const bounds = new maplibregl.LngLatBounds(pts[0], pts[0]);
    for (const p of pts) bounds.extend(p);
    map.fitBounds(bounds, { padding: { top: 48, right: 500, bottom: 72, left: 48 }, duration: 400, maxZoom: 21 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  return <div ref={containerRef} className="map-root h-full w-full" />;
}
