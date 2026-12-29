"use client";

import { cn } from "@/lib/cn";
import { useEffect, useRef, useState } from "react";
import { geometryFile, measurementFeature } from "@/lib/geometry-export";
import { Download, Ruler } from "lucide-react";
import { Marker, type Map, type MapMouseEvent, type GeoJSONSource } from "maplibre-gl";
import { useT } from "@/components/locale";
import {
  AREA_UNITS,
  DISTANCE_UNITS,
  measureAfterContextMenu,
  measureAnchor,
  measureFeatures,
  measureLabel,
  type AreaUnit,
  type DistanceUnit,
  type LngLat,
  type MeasureMode,
} from "@/lib/measure";

type Path = { points: LngLat[]; cursor: LngLat | null; finished: boolean };
const empty: Path = { points: [], cursor: null, finished: false };

function paint(map: Map, data: GeoJSON.FeatureCollection) {
  const source = map.getSource<GeoJSONSource>("measure");
  if (source) {
    source.setData(data);
    return;
  }
  if (!map.isStyleLoaded()) return;
  map.addSource("measure", { type: "geojson", data });
  map.addLayer({
    id: "measure-fill",
    type: "fill",
    source: "measure",
    filter: ["==", ["geometry-type"], "Polygon"],
    paint: { "fill-color": "#1d1d1f", "fill-opacity": 0.08 },
  });
  map.addLayer({
    id: "measure-line",
    type: "line",
    source: "measure",
    filter: ["!=", ["geometry-type"], "Point"],
    paint: { "line-color": "#1d1d1f", "line-width": 2 },
  });
  map.addLayer({
    id: "measure-points",
    type: "circle",
    source: "measure",
    filter: ["any", ["==", ["geometry-type"], "Point"], ["==", ["geometry-type"], "MultiPoint"]],
    paint: {
      "circle-radius": 4,
      "circle-color": "#1d1d1f",
      "circle-stroke-width": 2,
      "circle-stroke-color": "#ffffff",
    },
  });
}

export function Measure({
  map,
  open,
  toggle,
  unit,
  download,
}: {
  download: (blob: Blob, filename: string) => void;
  map: Map | null;
  open: boolean;
  toggle: (value: boolean) => void;
  unit: "ft" | "m";
}) {
  const t = useT();
  const [measureMode, setMode] = useState<MeasureMode>("distance");
  const [distanceUnit, onDistanceUnit] = useState<DistanceUnit>(unit);
  const [areaUnit, onAreaUnit] = useState<AreaUnit>(unit === "m" ? "m2" : "ac");
  const [{ points, cursor, finished }, setPath] = useState<Path>(empty);
  const [exporting, setExporting] = useState(false);
  const feature = finished ? measurementFeature(measureMode, points) : null;
  const readout = useRef<HTMLDivElement>(null);
  const end = useRef(toggle);
  useEffect(() => {
    end.current = toggle;
  }, [toggle]);

  useEffect(() => {
    if (!map || !open) return;
    const canvas = map.getCanvas();
    const finish = (close: boolean) => {
      const required = measureMode === "area" ? 3 : measureMode === "distance" ? 2 : 1;
      setPath((p) => {
        if (p.points.length < required) return close ? empty : p;
        return close ? { ...measureAfterContextMenu(p.points), cursor: null } : { ...p, finished: true, cursor: null };
      });
      if (close) end.current(false);
    };
    const click = (e: MapMouseEvent) => {
      if (e.originalEvent.button || e.originalEvent.detail > 1) return;
      const point = e.lngLat.toArray();
      setPath((p) => ({ points: p.finished ? [point] : [...p.points, point], cursor: null, finished: false }));
    };
    const move = (e: MapMouseEvent) =>
      setPath((p) =>
        !p.points.length || p.finished || measureMode === "point" ? p : { ...p, cursor: e.lngLat.toArray() },
      );
    const dbl = (e: MapMouseEvent) => {
      e.preventDefault();
      finish(false);
    };
    const context = (e: MouseEvent) => {
      e.preventDefault();
      finish(true);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPath(empty);
        end.current(false);
      }
      if (e.key === "Enter" && !(e.target instanceof Element && e.target.closest("input,select,button,summary")))
        finish(false);
    };
    canvas.style.cursor = "crosshair";
    map.doubleClickZoom.disable();
    map.on("click", click);
    map.on("mousemove", move);
    map.on("dblclick", dbl);
    canvas.addEventListener("contextmenu", context);
    window.addEventListener("keydown", key);
    return () => {
      map.off("click", click);
      map.off("mousemove", move);
      map.off("dblclick", dbl);
      canvas.removeEventListener("contextmenu", context);
      window.removeEventListener("keydown", key);
      canvas.style.cursor = "";
      map.doubleClickZoom.enable();
    };
  }, [map, open, measureMode]);

  const label = measureLabel(measureMode, points, cursor, finished, distanceUnit, areaUnit);
  const marker = useRef<Marker | null>(null);
  useEffect(() => {
    if (!map || !readout.current) return;
    const pin = new Marker({ element: readout.current, anchor: "top", offset: [0, 10] });
    marker.current = pin;
    return () => {
      pin.remove();
      marker.current = null;
    };
  }, [map]);
  useEffect(() => {
    if (!map) return;
    const update = () => {
      const visible = open || finished;
      paint(map, measureFeatures(measureMode, visible ? points : [], visible ? cursor : null, finished));
      const at = measureAnchor(measureMode, points, cursor, finished);
      const pin = marker.current;
      if (pin && at && visible && label) {
        pin.setLngLat(at);
        if (!pin.getElement().isConnected || !map.getContainer().contains(pin.getElement())) pin.addTo(map);
      } else pin?.remove();
    };
    update();
    map.on("style.load", update);
    map.on("idle", updateOnMissing);
    function updateOnMissing() {
      if (!map?.getSource("measure")) update();
    }
    return () => {
      map.off("style.load", update);
      map.off("idle", updateOnMissing);
    };
  }, [map, measureMode, points, cursor, finished, open, label]);
  useEffect(
    () => () => {
      map?.getSource<GeoJSONSource>("measure")?.setData({ type: "FeatureCollection", features: [] });
    },
    [map],
  );

  function onMeasureMode(mode: MeasureMode) {
    setExporting(false);
    setPath(empty);
    setMode(mode);
  }
  return (
    <>
      <button
        type="button"
        className="grid h-10 w-10 place-items-center rounded-xl hover:bg-black/5 aria-pressed:bg-blue/10 aria-pressed:text-blue"
        title={t("Measure")}
        aria-label={t("Measure")}
        aria-pressed={open}
        onClick={() => {
          if (!finished) setPath(empty);
          toggle(!open);
        }}
      >
        <Ruler size={16} />
      </button>
      {feature && (
        <div
          className="absolute left-full top-0 ml-2 md:left-0 md:top-full md:ml-0 md:mt-2"
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setExporting(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setExporting(false);
          }}
        >
          <button
            type="button"
            title={t("Export measurement")}
            aria-label={t("Export measurement")}
            aria-expanded={exporting}
            className="glass grid h-10 w-10 place-items-center rounded-2xl hover:bg-black/5"
            onClick={(e) => {
              e.currentTarget.focus();
              setExporting(!exporting);
            }}
          >
            <Download size={16} />
          </button>
          {exporting && (
            <div className="absolute right-0 top-12 grid w-40 rounded-xl bg-white p-1 shadow-lg md:left-12 md:top-0">
              {(
                [
                  ["geojson", "GeoJSON"],
                  ["kml", "KML"],
                  ["shp", "Shapefile"],
                ] as const
              ).map(([format, label]) => (
                <button
                  type="button"
                  key={format}
                  className="rounded-lg px-3 py-2 text-left text-sm hover:bg-black/5"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={async () => {
                    setExporting(false);
                    const file = await geometryFile(feature, format);
                    download(file.blob, file.filename);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <div hidden>
        <div className="measure-readout" ref={readout}>
          <span>
            <span>{label?.replace("segment ", t("segment") + " ")}</span>
            <button
              type="button"
              className="measure-clear"
              aria-label={t("Clear measurement")}
              onClick={() => {
                setExporting(false);
                setPath(empty);
              }}
            >
              ×
            </button>
          </span>
        </div>
      </div>
      {open ? (
        <div className="glass absolute top-12 -left-20 z-20 w-56 rounded-2xl p-2 md:absolute md:top-0 md:left-full md:ml-2 md:w-56">
          <div className="grid grid-cols-3 gap-1">
            {(["distance", "area", "point"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={measureMode === mode}
                onClick={() => onMeasureMode(mode)}
                className={cn(
                  "h-8 rounded-full text-sm font-medium",
                  measureMode === mode ? "bg-blue/10 text-blue" : "bg-black/5",
                )}
              >
                {t(mode === "distance" ? "Distance" : mode === "area" ? "Area" : "Point")}
              </button>
            ))}
          </div>
          {measureMode !== "point" ? (
            <label className="mt-2 block text-xs text-muted">
              {t(measureMode === "area" ? "Area" : "Distance")}
              <select
                value={measureMode === "area" ? areaUnit : distanceUnit}
                onChange={(event) => {
                  if (measureMode === "area") onAreaUnit(event.target.value as AreaUnit);
                  else onDistanceUnit(event.target.value as DistanceUnit);
                }}
                className="mt-1 h-9 w-full rounded-lg border border-black/10 bg-white px-2 text-sm text-ink"
              >
                {(measureMode === "area" ? AREA_UNITS : DISTANCE_UNITS).map((unit) => (
                  <option key={unit.id} value={unit.id}>
                    {unit.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {measureMode === "area" ? (
            <label className="mt-2 block text-xs text-muted">
              {t("Perimeter")}
              <select
                value={distanceUnit}
                onChange={(event) => onDistanceUnit(event.target.value as DistanceUnit)}
                className="mt-1 h-9 w-full rounded-lg border border-black/10 bg-white px-2 text-sm text-ink"
              >
                {DISTANCE_UNITS.map((unit) => (
                  <option key={unit.id} value={unit.id}>
                    {unit.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
