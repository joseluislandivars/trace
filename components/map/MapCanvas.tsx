"use client";
import { watchDetail } from "@/lib/detail";

import "maplibre-gl/dist/maplibre-gl.css";
import { setWorkerUrl, LngLatBounds, Map, ScaleControl, type ImageSource } from "maplibre-gl";
import { useCallback, useEffect, useRef, useState } from "react";
import { BASEMAPS, type BasemapId } from "@/components/map/basemaps";
import type { Position } from "@/lib/geometry";
import { MAX_RASTER_SCALE, rasterPixelScale, rasterResampling, zoomForPixelScale } from "@/lib/raster-zoom";

setWorkerUrl("/maplibre-gl-worker.mjs");

export type MapOverlayImage = {
  url: string;
  coordinates: [Position, Position, Position, Position];
  rasterWidth: number;
  rasterHeight: number;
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
  onReady: (map: Map) => void;
  rotating: boolean;
  measuring: boolean;
  metric: boolean;
  basemap: BasemapId;
  detailFile: File | null;
  image: MapOverlayImage | null;
  features: MapFeatureCollection;
  showLabels: boolean;
  fitKey: number;
  zoom: { dir: 1 | -1; n: number } | null;
  drawMode: boolean;
  areaCorners: Position[] | null;
  onAoiChange: (bounds: Position[] | null) => void;
  onSelect: (key: string, wholeRow: boolean) => void;
};

type ProjectedPoly = {
  key: string;
  label: string;
  selected: boolean;
  points: string;
  cx: number;
  cy: number;
  room: number;
};

type ProjectedRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

function polygonCenter(ring: Position[]): Position {
  const pts = ring.length > 1 ? ring.slice(0, -1) : ring;
  if (!pts.length) return [0, 0];
  let sx = 0;
  let sy = 0;
  for (const [x, y] of pts) {
    sx += x;
    sy += y;
  }
  return [sx / pts.length, sy / pts.length];
}

export function MapCanvas({
  onReady, rotating, measuring, metric,
  basemap,
  image,
  detailFile,
  features,
  showLabels,
  fitKey,
  zoom,
  drawMode,
  areaCorners,
  onAoiChange,
  onSelect,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<Map | null>(null);
  const scaleRef = useRef<ScaleControl | null>(null);
  const prevBasemapRef = useRef<BasemapId>(basemap);

  const imageRef = useRef<MapOverlayImage | null>(image);
  const featuresRef = useRef<MapFeatureCollection>(features);
  const aoiRef = useRef<Position[] | null>(areaCorners);

  useEffect(() => { imageRef.current = image; }, [image]);
  useEffect(() => { featuresRef.current = features; }, [features]);
  useEffect(() => { aoiRef.current = areaCorners; }, [areaCorners]);

  // Projected SVG overlay state (always renders reliably above the mosaic, independent of MapLibre WebGL/glyphs).
  const [projPolys, setProjPolys] = useState<ProjectedPoly[]>([]);
  const [projAoi, setProjAoi] = useState<string | null>(null);

  // Live screen-space rectangle while user drags in Select area mode.
  const dragStartPx = useRef<{ x: number; y: number } | null>(null);
  const [dragRect, setDragRect] = useState<ProjectedRect | null>(null);

  const applyRasterView = useCallback((map: Map) => {
    const img = imageRef.current;
    if (!img?.rasterWidth) return;
    const scale = rasterPixelScale(map, img.coordinates, img.rasterWidth);
    const resampling = rasterResampling(scale);
    for (const layer of ["trace-mosaic-layer", "mosaic-detail"]) {
      if (map.getLayer(layer)) map.setPaintProperty(layer, "raster-resampling", resampling);
    }
    const root = containerRef.current;
    if (root) root.dataset.pixelScale = scale.toFixed(3);
  }, []);

  const applyZoomLimits = useCallback((map: Map) => {
    const img = imageRef.current;
    if (!img?.rasterWidth) {
      map.setMinZoom(0);
      map.setMaxZoom(22);
      return;
    }
    const scale = rasterPixelScale(map, img.coordinates, img.rasterWidth);
    if (scale > 0) map.setMaxZoom(zoomForPixelScale(map.getZoom(), scale, MAX_RASTER_SCALE));
  }, []);

  const syncMosaic = useCallback((map: Map) => {
    try {
      const img = imageRef.current;
      const src = map.getSource("trace-mosaic") as ImageSource | undefined;
      if (!img) {
        if (map.getLayer("trace-mosaic-layer")) map.removeLayer("trace-mosaic-layer");
        if (src) map.removeSource("trace-mosaic");
        map.setMinZoom(0);
        map.setMaxZoom(22);
        return;
      }
      if (src) {
        src.updateImage({ url: img.url, coordinates: img.coordinates });
      } else {
        map.addSource("trace-mosaic", {
          type: "image",
          url: img.url,
          coordinates: img.coordinates,
        });
        map.addLayer({
          id: "trace-mosaic-layer",
          type: "raster",
          source: "trace-mosaic",
          paint: { "raster-opacity": 1, "raster-fade-duration": 0, "raster-resampling": "linear" },
        }, map.getLayer("measure-fill") ? "measure-fill" : undefined);
      }
      applyZoomLimits(map);
      applyRasterView(map);
    } catch {
      // Style may still be initializing; load/style.load will retry.
    }
  }, [applyRasterView, applyZoomLimits]);

  const reproject = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;

    const aoi = aoiRef.current;
    setProjAoi(aoi?.map(point => {
      const p = map.project(point);
      return `${p.x},${p.y}`;
    }).join(" ") ?? null);

    const feats = featuresRef.current.features;
    if (!feats.length) {
      setProjPolys([]);
      return;
    }
    const next: ProjectedPoly[] = feats.map((f) => {
      const ring = f.geometry.coordinates[0];
      const pts = ring.map((pt) => {
        const sp = map.project([pt[0], pt[1]]);
        return `${sp.x.toFixed(1)},${sp.y.toFixed(1)}`;
      });
      const c = polygonCenter(ring);
      const cp = map.project([c[0], c[1]]);
      return {
        key: f.properties.key,
        label: f.properties.label,
        selected: f.properties.selected === 1,
        points: pts.join(" "),
        room: Math.min(...ring.slice(0, 2).map((p, i) => map.project(p).dist(map.project(ring[i + 1])))),
        cx: cp.x,
        cy: cp.y,
      };
    });
    setProjPolys(next);
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const map = new Map({
      container: el,
      style: BASEMAPS[basemap],
      center: [0, 20],
      zoom: 1.6,
      bearingSnap: 0,
      dragRotate: false, // Use the same vertical gesture on the map and the drawing layer.
      maxPitch: 0,
      attributionControl: { compact: true },
    });
    const scale = new ScaleControl({ maxWidth: 120, unit: metric ? "metric" : "imperial" });
    map.addControl(scale, "bottom-left");
    scaleRef.current = scale;
    mapRef.current = map;
    onReady(map);

    const sync = () => {
      syncMosaic(map);
      reproject();
    };
    map.on("load", sync);
    map.on("style.load", sync);
    map.on("move", reproject);
    map.on("zoom", () => { reproject(); applyRasterView(map); });
    map.on("moveend", () => applyRasterView(map));
    map.on("resize", reproject);

    const forwardWheel = (event: WheelEvent) => {
      const canvas = map.getCanvas();
      if (event.composedPath().includes(canvas)) return;
      event.preventDefault();
      canvas.dispatchEvent(new WheelEvent("wheel", event));
    };
    el.parentElement?.addEventListener("wheel", forwardWheel, { passive: false });

    return () => {
      el.parentElement?.removeEventListener("wheel", forwardWheel);
      map.remove();
      mapRef.current = null;
      scaleRef.current = null;
    };

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || prevBasemapRef.current === basemap) return;
    prevBasemapRef.current = basemap;
    map.setStyle(BASEMAPS[basemap]);
  }, [basemap]);

  useEffect(() => {
    scaleRef.current?.setUnit(metric ? "metric" : "imperial");
  }, [metric]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !zoom) return;
    if (zoom.dir === 1) map.zoomIn({ duration: 200 });
    else map.zoomOut({ duration: 200 });
  }, [zoom]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    syncMosaic(map);
    reproject();
  }, [image, syncMosaic, reproject]);

  useEffect(() => {
    reproject();
  }, [features, areaCorners, reproject]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !fitKey) return;
    const pts: Position[] = [];
    if (image && !features.features.length) pts.push(...image.coordinates);
    for (const f of features.features) {
      pts.push(...f.geometry.coordinates[0]);
    }
    if (!pts.length) return;
    const bounds = new LngLatBounds(pts[0], pts[0]);
    for (const p of pts) bounds.extend(p);
    const mobile = window.innerWidth < 768;
    const sheet = document.querySelector(".sheet-frame")?.getBoundingClientRect();
    const padding = mobile
      ? { top: 72, right: 18, bottom: Math.min(window.innerHeight - 95, window.innerHeight - (sheet?.top ?? 0) + 85), left: 18 }
      : { top: 64, right: 514, bottom: 74, left: 74 };
    const fit = () => {
      const camera = map.cameraForBounds(bounds, { padding });
      if (camera?.zoom != null) map.setMinZoom(camera.zoom);
    };
    map.once("moveend", fit);
    map.fitBounds(bounds, { bearing: features.features.length ? map.getBearing() : 0, padding, duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 350, maxZoom: map.getMaxZoom() });
    if (!map.isMoving()) fit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  const rotation = useRef<{ y: number; id: number } | null>(null);
  const polyDrag = useRef<{ key: string; x: number; y: number; moved: boolean; wholeRow: boolean } | null>(null);
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const map = mapRef.current;
    if (!map || !e.isPrimary || measuring) return;
    if (rotating || e.button === 2 || e.ctrlKey) {
      e.preventDefault();
      map.stop();
      e.currentTarget.setPointerCapture(e.pointerId);
      rotation.current = { y: e.clientY, id: e.pointerId };
      return;
    }
    if (!drawMode || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    dragStartPx.current = { x, y };
    setDragRect({ left: x, top: y, width: 0, height: 0 });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const turn = rotation.current;
    if (turn && turn.id === e.pointerId) {
      // Up moves the top of the image clockwise. Use incremental deltas so
      // switching precision mid-drag never replays the previous movement.
      const dy = e.clientY - turn.y;
      turn.y = e.clientY;
      const map = mapRef.current;
      if (map && dy) map.setBearing(map.getBearing() + dy * (e.shiftKey ? 0.03 : 0.2));
      return;
    }
    if (!e.isPrimary || !drawMode || !dragStartPx.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const start = dragStartPx.current;
    setDragRect({
      left: Math.min(start.x, x),
      top: Math.min(start.y, y),
      width: Math.abs(x - start.x),
      height: Math.abs(y - start.y),
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (rotation.current?.id === e.pointerId) { rotation.current = null; return; }
    if (!e.isPrimary || !drawMode || !dragStartPx.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const start = dragStartPx.current;
    dragStartPx.current = null;
    setDragRect(null);

    const map = mapRef.current;
    if (!map || Math.abs(x - start.x) < 6 || Math.abs(y - start.y) < 6) return;
    const left = Math.min(start.x, x), right = Math.max(start.x, x);
    const top = Math.min(start.y, y), bottom = Math.max(start.y, y);
    onAoiChange([[left, top], [right, top], [right, bottom], [left, bottom]]
      .map(([px, py]) => map.unproject([px, py]).toArray()));
  };

  useEffect(() => {
    const map = mapRef.current;
    if (map && image && detailFile) return watchDetail(map, detailFile, image.coordinates, "trace-mosaic-layer");
  }, [image, detailFile]);

  return (
    <div
      className="relative h-full w-full"
      onContextMenu={e => e.preventDefault()}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => { rotation.current = null; dragStartPx.current = null; setDragRect(null); }}
    >
      <div ref={containerRef} className="map-root h-full w-full" />

      {/* Always-visible SVG overlay for AOI box & delineated plot/row boundaries */}
      <svg className="pointer-events-none absolute inset-0 z-10 h-full w-full overflow-visible">
        {projAoi ? (
          <polygon
            points={projAoi}
            fill="rgba(0, 113, 227, 0.08)"
            stroke="#0071e3"
            strokeWidth={2}
            strokeDasharray="6 4"
          />
        ) : null}

        {projPolys.map((p) => (
          <polygon
            key={p.key}
            points={p.points}
            fill={p.selected ? "rgba(0, 113, 227, 0.28)" : "rgba(250, 204, 21, 0.16)"}
            stroke={p.selected ? "#0071e3" : "#facc15"}
            strokeWidth={p.selected ? 2.5 : 2}
            className={measuring ? "pointer-events-none" : "pointer-events-auto cursor-pointer"}
            role="button"
            aria-label={p.room > p.label.length * 6 + 10 || p.selected ? p.label : p.label.split(" · ")[0]}
            tabIndex={0}
            aria-pressed={p.selected}
            onKeyDown={e => {
              if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(p.key, e.shiftKey); }
            }}
            onPointerDown={(e) => {
              if (measuring || e.button !== 0) return;
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              polyDrag.current = { key: p.key, x: e.clientX, y: e.clientY, moved: false, wholeRow: e.shiftKey };
            }}
            onPointerMove={(e) => {
              const drag = polyDrag.current;
              const map = mapRef.current;
              if (!drag || drag.key !== p.key || !map) return;
              const dx = e.clientX - drag.x;
              const dy = e.clientY - drag.y;
              if (!drag.moved && Math.hypot(dx, dy) < 4) return;
              drag.moved = true;
              drag.x = e.clientX;
              drag.y = e.clientY;
              map.panBy([-dx, -dy], { duration: 0 });
            }}
            onPointerUp={() => {
              const drag = polyDrag.current;
              polyDrag.current = null;
              if (drag && drag.key === p.key && !drag.moved) onSelect(drag.key, drag.wholeRow);
            }}
          />
        ))}
      </svg>

      {/* Crisp FID labels */}
      {showLabels && projPolys.length > 0 ? (
        <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
          {projPolys.filter(p => p.selected || p.room >= 14).map((p) => (
            <div
              key={p.key}
              className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full px-1 py-0.5 text-[10px] font-semibold leading-none text-white shadow-sm whitespace-nowrap"
              style={{
                left: p.cx,
                top: p.cy,
                backgroundColor: p.selected ? "#0071e3" : "rgba(15, 23, 42, 0.8)",
              }}
            >
              {p.room > p.label.length * 6 + 10 || p.selected ? p.label : p.label.split(" · ")[0]}
            </div>
          ))}
        </div>
      ) : null}

      {/* Screen-space drag layer when Select area is active */}
      {drawMode || rotating ? (
        <div
          className={"absolute inset-0 z-20 select-none touch-none " + (rotating ? "cursor-ns-resize" : "cursor-crosshair")}
        >
          {dragRect ? (
            <div
              className="pointer-events-none absolute border-2 border-dashed border-[#0071e3] bg-[#0071e3]/15"
              style={{
                left: dragRect.left,
                top: dragRect.top,
                width: dragRect.width,
                height: dragRect.height,
              }}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
