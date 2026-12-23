"use client";

import { Download, Info, Layers, Minus, Plus, Trash2, Upload } from "lucide-react";
import proj4 from "proj4";
import { useEffect, useMemo, useRef, useState } from "react";
import { Toaster, toast } from "sonner";
import { AreaPill } from "@/components/area-pill";
import { LocalRun } from "@/components/local-run";
import { LanguageToggle, useDocumentLanguage, useFill, useT } from "@/components/locale";
import { MapCanvas, type MapFeatureCollection, type MapOverlayImage } from "@/components/map/MapCanvas";
import type { BasemapId } from "@/components/map/basemaps";
import { Button } from "@/components/ui/button";
import { UnitPicker } from "@/components/unit-picker";
import { summarizeAreas } from "@/lib/area-pill";
import { parseFieldBook, type ParsedFieldBook } from "@/lib/csv";
import {
  DEFAULT_PARAMS,
  assignFids,
  type DelineateParams,
  type DelineatedBox,
  type DelineationResult,
  type LayoutMode,
  type NumberingOrder,
  type StartCorner,
} from "@/lib/delineate";
import { exportFieldBookCsvText, exportGeoJsonText, exportShapefileZip, type ExportCrs } from "@/lib/export";
import type { Position } from "@/lib/geometry";
import { displayValue, type Unit } from "@/lib/units";

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function rgbaToObjectUrl(rgba: Uint8Array, width: number, height: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      reject(new Error("Canvas unavailable"));
      return;
    }
    const imgData = new ImageData(new Uint8ClampedArray(rgba), width, height);
    ctx.putImageData(imgData, 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) reject(new Error("Could not encode preview"));
      else resolve(URL.createObjectURL(blob));
    }, "image/png");
  });
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="flex h-10 w-10 items-center justify-center text-ink hover:bg-black/5"
    >
      {children}
    </button>
  );
}

function FileSlot({
  label,
  hint,
  file,
  accept,
  onFile,
  onClear,
}: {
  label: string;
  hint: string;
  file: File | null;
  accept: string;
  onFile: (file: File | null) => void;
  onClear?: () => void;
}) {
  const t = useT();
  const inputRef = useRef<HTMLInputElement | null>(null);
  return (
    <div className="file-row">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-[13px] font-medium text-ink">{label}</span>
          <span className="inline-flex text-muted" title={hint} aria-label={hint}>
            <Info className="h-3.5 w-3.5 shrink-0" />
          </span>
        </div>
        <p className="truncate text-[11px] text-muted">{file ? file.name : t("No file chosen")}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {file && onClear ? (
          <button
            type="button"
            onClick={onClear}
            className="rounded-full px-2 py-1 text-[11px] text-muted hover:bg-black/5 hover:text-ink"
          >
            {t("Remove")}
          </button>
        ) : null}
        <label className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full bg-black/5 px-3 text-xs font-medium text-ink hover:bg-black/10">
          <Upload className="h-3.5 w-3.5" />
          <span>{file ? t("Replace") : t("Choose")}</span>
          <input
            ref={inputRef}
            type="file"
            accept={accept}
            className="sr-only"
            onChange={(e) => {
              onFile(e.target.files?.[0] ?? null);
              e.target.value = "";
            }}
          />
        </label>
      </div>
    </div>
  );
}

export function TraceApp() {
  useDocumentLanguage();
  const t = useT();
  const fillText = useFill();

  const [unit, setUnit] = useState<Unit>("m");
  const [basemap, setBasemap] = useState<BasemapId>("satellite");
  const [mapMenuOpen, setMapMenuOpen] = useState(false);
  const [zoom, setZoom] = useState<{ dir: 1 | -1; n: number } | null>(null);
  const [fitKey, setFitKey] = useState(0);

  const [rgbFile, setRgbFile] = useState<File | null>(null);
  const [chmFile, setChmFile] = useState<File | null>(null);
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [fieldBook, setFieldBook] = useState<ParsedFieldBook | null>(null);

  const [preview, setPreview] = useState<MapOverlayImage | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  const [params, setParams] = useState<DelineateParams>(DEFAULT_PARAMS);
  const [startCorner, setStartCorner] = useState<StartCorner>("tl");
  const [numbering, setNumbering] = useState<NumberingOrder>("standard");
  const [exportCrs, setExportCrs] = useState<ExportCrs>("epsg4326");
  const [showLabels, setShowLabels] = useState(true);

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ pct: number; template: string } | null>(null);
  const [result, setResult] = useState<DelineationResult | null>(null);
  const [boxes, setBoxes] = useState<DelineatedBox[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const previewWorkerRef = useRef<Worker | null>(null);

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      previewWorkerRef.current?.terminate();
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  // Load raster preview whenever RGB file changes.
  useEffect(() => {
    previewWorkerRef.current?.terminate();
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreview(null);
    if (!rgbFile) return;

    const worker = new Worker(new URL("../workers/preview.worker.ts", import.meta.url));
    previewWorkerRef.current = worker;
    worker.onmessage = async (event: MessageEvent<{ type: string; rgba?: Uint8Array; width?: number; height?: number; corners?: [Position, Position, Position, Position] }>) => {
      if (previewWorkerRef.current !== worker) return;
      const d = event.data;
      if ((d.type === "frame" || d.type === "done") && d.rgba && d.width && d.height && d.corners) {
        try {
          const url = await rgbaToObjectUrl(d.rgba, d.width, d.height);
          if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
          previewUrlRef.current = url;
          setPreview({ url, coordinates: d.corners });
          if (d.type === "done") setFitKey((k) => k + 1);
        } catch {
          // Ignore preview encoding hiccups.
        }
      }
    };
    worker.postMessage({ file: rgbFile, maxSize: 1024 });
    return () => worker.terminate();
  }, [rgbFile]);

  // Re-assign FIDs & re-apply CSV join whenever ordering, field book, or boxes change.
  const orderedBoxes = useMemo(() => {
    const numbered = assignFids(boxes, startCorner, numbering);
    if (!fieldBook || !fieldBook.byFid.size) return numbered;
    return numbered.map((box) => {
      const match = fieldBook.byFid.get(box.fid);
      if (!match) return { ...box, extra: {} };
      const extra: Record<string, string | number | null> = {};
      for (const [k, v] of Object.entries(match)) {
        if (k.toLowerCase() === "fid") continue;
        extra[k] = v;
      }
      return { ...box, extra };
    });
  }, [boxes, startCorner, numbering, fieldBook]);

  const matchedCsvCount = useMemo(() => {
    if (!fieldBook) return 0;
    return orderedBoxes.filter((b) => Object.keys(b.extra).length > 0).length;
  }, [orderedBoxes, fieldBook]);

  // Project native CRS boxes to WGS84 for display on MapLibre GL.
  const mapFeatures = useMemo<MapFeatureCollection>(() => {
    if (!result || !orderedBoxes.length) return { type: "FeatureCollection", features: [] };
    const converter = result.crs.proj4 ? proj4(result.crs.proj4, "WGS84") : null;
    const toLonLat = (p: Position): Position => {
      if (!converter) return p;
      const [lon, lat] = converter.forward([p[0], p[1]]);
      return [lon, lat];
    };
    return {
      type: "FeatureCollection",
      features: orderedBoxes.map((b) => {
        const nameVal = b.extra.name ?? b.extra.Name ?? b.extra.variety ?? b.extra.genotype;
        const label = nameVal ? `${b.fid} · ${nameVal}` : String(b.fid);
        return {
          type: "Feature",
          properties: {
            key: b.key,
            fid: b.fid,
            row: b.row,
            col: b.col,
            selected: b.key === selectedKey ? 1 : 0,
            label,
          },
          geometry: {
            type: "Polygon",
            coordinates: [b.ringNative.map(toLonLat)],
          },
        };
      }),
    };
  }, [result, orderedBoxes, selectedKey]);

  const areaSummary = useMemo(() => summarizeAreas(mapFeatures.features), [mapFeatures]);
  const selectedBox = useMemo(() => orderedBoxes.find((b) => b.key === selectedKey) ?? null, [orderedBoxes, selectedKey]);

  async function handleCsvUpload(file: File | null) {
    setCsvFile(file);
    if (!file) {
      setFieldBook(null);
      return;
    }
    try {
      const text = await file.text();
      const parsed = parseFieldBook(text);
      setFieldBook(parsed);
      toast.success(fillText("{n} matched CSV rows", { n: parsed.rowCount }));
    } catch {
      setFieldBook(null);
      toast.error(t("The run failed."));
    }
  }

  function runDelineation() {
    if (!rgbFile) {
      toast.error(t("Choose an RGB orthomosaic first."));
      return;
    }
    workerRef.current?.terminate();
    const worker = new Worker(new URL("../workers/delineate.worker.ts", import.meta.url));
    workerRef.current = worker;
    setRunning(true);
    setProgress({ pct: 4, template: "Opening the mosaic" });
    setSelectedKey(null);

    worker.onmessage = (event: MessageEvent<{ type: string; pct?: number; template?: string; result?: DelineationResult; message?: string }>) => {
      if (workerRef.current !== worker) return;
      const d = event.data;
      if (d.type === "progress" && d.template) {
        setProgress({ pct: d.pct ?? 0, template: d.template });
      } else if (d.type === "result" && d.result) {
        setResult(d.result);
        setBoxes(d.result.boxes);
        setRunning(false);
        setProgress(null);
        setFitKey((k) => k + 1);
        if (!d.result.boxes.length) {
          toast.error(t("No plots or rows were detected. Try adjusting the sensitivity or minimum gap."));
        }
      } else if (d.type === "error") {
        toast.error(t(d.message || "The run failed."));
        setRunning(false);
        setProgress(null);
      }
    };
    worker.onerror = () => {
      toast.error(t("The run failed."));
      setRunning(false);
      setProgress(null);
    };
    worker.postMessage({
      rgb: rgbFile,
      chm: chmFile,
      params,
      startCorner,
      numbering,
      maxWorkingSize: 1100,
    });
  }

  function stopRun() {
    workerRef.current?.terminate();
    workerRef.current = null;
    setRunning(false);
    setProgress(null);
  }

  function deleteSelected() {
    if (!selectedKey) return;
    setBoxes((prev) => prev.filter((b) => b.key !== selectedKey));
    setSelectedKey(null);
  }

  async function handleExport(kind: "geojson" | "shp" | "csv") {
    if (!result || !orderedBoxes.length) return;
    if (kind === "geojson") {
      const text = exportGeoJsonText(orderedBoxes, result.crs, exportCrs);
      downloadBlob(new Blob([text], { type: "application/geo+json" }), "trace_boundaries.geojson");
    } else if (kind === "csv") {
      const text = exportFieldBookCsvText(orderedBoxes);
      downloadBlob(new Blob([text], { type: "text/csv;charset=utf-8" }), "trace_fieldbook.csv");
    } else {
      const blob = await exportShapefileZip(orderedBoxes, result.crs, exportCrs);
      downloadBlob(blob, "trace_boundaries_shapefile.zip");
    }
  }

  return (
    <main className="relative h-dvh">
      <Toaster theme="light" position="top-center" />
      <MapCanvas
        metric={unit === "m"}
        basemap={basemap}
        image={preview}
        features={mapFeatures}
        showLabels={showLabels}
        fitKey={fitKey}
        zoom={zoom}
        onSelect={setSelectedKey}
      />

      <div className="map-chrome">
        <div className="language-pill glass pointer-events-auto w-fit rounded-full p-[5px]">
          <LanguageToggle className="bg-transparent" />
        </div>
        <div className="map-toolbar pointer-events-auto flex gap-2">
          <div className="map-tool-group glass flex h-10 overflow-hidden rounded-2xl">
            <IconButton label={t("Zoom in")} onClick={() => setZoom((item) => ({ dir: 1, n: (item?.n ?? 0) + 1 }))}>
              <Plus className="h-4 w-4" />
            </IconButton>
            <IconButton label={t("Zoom out")} onClick={() => setZoom((item) => ({ dir: -1, n: (item?.n ?? 0) + 1 }))}>
              <Minus className="h-4 w-4" />
            </IconButton>
          </div>
          <div
            className="map-tool-group relative glass flex h-10 rounded-2xl"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) setMapMenuOpen(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") setMapMenuOpen(false);
            }}
          >
            <IconButton label={t("Map style")} onClick={() => setMapMenuOpen(!mapMenuOpen)}>
              <Layers className="h-4 w-4" />
            </IconButton>
            {mapMenuOpen && (
              <div role="menu" className="map-style-menu absolute left-0 top-12 grid w-40 rounded-xl bg-white p-1 shadow-lg">
                {(["satellite", "none"] as const).map((id) => (
                  <button
                    key={id}
                    role="menuitemradio"
                    aria-checked={basemap === id}
                    className="rounded-lg px-2 py-1.5 text-left text-sm aria-checked:bg-black/5"
                    onClick={() => {
                      setBasemap(id);
                      setMapMenuOpen(false);
                    }}
                  >
                    {t(id === "satellite" ? "Satellite" : "None")}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {mapFeatures.features.length > 0 && areaSummary ? (
        <div className="map-dock">
          <AreaPill label={t("Field")} summary={areaSummary} metric={unit === "m"} />
        </div>
      ) : null}

      <div className="sheet-frame">
        <section className="results-sheet glass flex flex-col rounded-3xl">
          <div className="flex items-center justify-between px-4 pt-4">
            <h1 className="text-lg font-semibold tracking-tight">Trace</h1>
            <span className="text-xs text-muted">{t("Files stay in this browser.")}</span>
          </div>

          <LocalRun />
          <UnitPicker unit={unit} change={setUnit} />

          <fieldset disabled={running} className="flex flex-col">
            <div className="flex flex-col gap-1 px-4 py-2">
              <FileSlot
                label={t("RGB Orthomosaic")}
                hint={t("GeoTIFF. RGB with red, green and blue as bands 1–3.")}
                file={rgbFile}
                accept=".tif,.tiff"
                onFile={setRgbFile}
                onClear={() => {
                  setRgbFile(null);
                  setResult(null);
                  setBoxes([]);
                }}
              />
              <FileSlot
                label={t("CHM (optional)")}
                hint={t("GeoTIFF. Canopy height model in metres. Helps separate weeds or closed alleys.")}
                file={chmFile}
                accept=".tif,.tiff"
                onFile={setChmFile}
                onClear={() => setChmFile(null)}
              />
              <FileSlot
                label={t("Field book CSV (optional)")}
                hint={t("FID 1 in the CSV matches wherever you set FID 1 to start on the boundaries. All extra columns (genotype, name, variety, etc.) are kept.")}
                file={csvFile}
                accept=".csv,text/csv"
                onFile={(f) => void handleCsvUpload(f)}
                onClear={() => void handleCsvUpload(null)}
              />
              <div className="flex items-center justify-between pt-0.5">
                <p className="text-[11px] leading-snug text-muted pr-2">
                  {t("FID 1 in the CSV matches wherever you set FID 1 to start on the boundaries. All extra columns (genotype, name, variety, etc.) are kept.")}
                </p>
                <a
                  href="/sample/fieldbook_sample.csv"
                  download="fieldbook_sample.csv"
                  className="shrink-0 text-[11px] font-medium text-blue hover:underline"
                >
                  {t("Sample CSV")}
                </a>
              </div>
              <p className="pt-1 text-[11px] text-muted">
                {t("Tip: If two flights do not align, run Parcel on each mosaic to align their boundaries.")}
              </p>
            </div>

            <div className="border-t border-black/5 px-4 py-2">
              <h2 className="mb-1.5 text-sm font-medium">{t("Layout")}</h2>
              <div className="grid grid-cols-2 gap-1.5" role="group" aria-label={t("Layout")}>
                {(["plots", "rows"] as LayoutMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={params.mode === m}
                    onClick={() => setParams((p) => ({ ...p, mode: m }))}
                    className={`rounded-xl border px-2.5 py-2 text-left text-xs transition ${
                      params.mode === m
                        ? "border-blue bg-blue/8 font-semibold text-blue"
                        : "border-black/10 bg-white/70 text-ink hover:bg-white"
                    }`}
                  >
                    {t(m === "plots" ? "Plots (with alleys)" : "Rows (spaced strips)")}
                  </button>
                ))}
              </div>
              <p className="mt-1 text-[11px] text-muted">
                {t(
                  params.mode === "plots"
                    ? "Distinct plots with bare spacing between them on all sides, such as alfalfa or research trials."
                    : "Non-overlapping parallel crop rows separated by inter-row spacing.",
                )}
              </p>
            </div>

            <div className="border-t border-black/5 px-4 py-2">
              <h2 className="mb-1.5 text-sm font-medium">{t("Numbering")}</h2>
              <div className="grid grid-cols-2 gap-2">
                <label className="field">
                  <span>{t("FID 1 starts at")}</span>
                  <select value={startCorner} onChange={(e) => setStartCorner(e.target.value as StartCorner)}>
                    <option value="tl">{t("Top-Left")}</option>
                    <option value="tr">{t("Top-Right")}</option>
                    <option value="bl">{t("Bottom-Left")}</option>
                    <option value="br">{t("Bottom-Right")}</option>
                  </select>
                </label>
                <label className="field">
                  <span>{t("Order")}</span>
                  <select value={numbering} onChange={(e) => setNumbering(e.target.value as NumberingOrder)}>
                    <option value="standard">{t("Standard")}</option>
                    <option value="serpentine">{t("Serpentine")}</option>
                  </select>
                </label>
              </div>
            </div>

            <details className="border-t border-black/5 px-4 py-2">
              <summary className="cursor-pointer text-sm font-medium text-ink">{t("Settings")} · {t("Advanced")}</summary>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <label className="field">
                  <span>{t("Vegetation sensitivity")}</span>
                  <input
                    type="number"
                    step="0.05"
                    min="0.4"
                    max="2.0"
                    value={params.sensitivity}
                    onChange={(e) => setParams((p) => ({ ...p, sensitivity: Number(e.target.value) || 1.0 }))}
                  />
                </label>
                <label className="field">
                  <span>{t("Min height")} (m)</span>
                  <input
                    type="number"
                    step="0.02"
                    min="0"
                    value={params.minHeightM}
                    onChange={(e) => setParams((p) => ({ ...p, minHeightM: Number(e.target.value) || 0 }))}
                  />
                </label>
                <label className="field">
                  <span>{t("Edge trim")} (m)</span>
                  <input
                    type="number"
                    step="0.05"
                    min="0"
                    value={params.edgeTrimM}
                    onChange={(e) => setParams((p) => ({ ...p, edgeTrimM: Number(e.target.value) || 0 }))}
                  />
                </label>
                <label className="field">
                  <span>{t("Min area")} (m²)</span>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={params.minAreaM2}
                    onChange={(e) => setParams((p) => ({ ...p, minAreaM2: Number(e.target.value) || 0 }))}
                  />
                </label>
                <label className="field">
                  <span>{t("Angle override (deg)")}</span>
                  <input
                    type="number"
                    step="0.5"
                    placeholder={t("Auto")}
                    value={params.angleOverrideDeg ?? ""}
                    onChange={(e) =>
                      setParams((p) => ({
                        ...p,
                        angleOverrideDeg: e.target.value === "" ? null : Number(e.target.value),
                      }))
                    }
                  />
                </label>
                <label className="field">
                  <span>{t("Output CRS")}</span>
                  <select value={exportCrs} onChange={(e) => setExportCrs(e.target.value as ExportCrs)}>
                    <option value="epsg4326">{t("EPSG:4326 (Lat/Lon)")}</option>
                    <option value="utm">{t("Projected UTM")}</option>
                  </select>
                </label>
              </div>
            </details>

            <div className="flex items-center gap-2 border-t border-black/5 px-4 py-3">
              <Button className="flex-1 bg-blue text-white hover:bg-blue/90" onClick={runDelineation} disabled={!rgbFile || running}>
                {running ? t("Delineating…") : t("Delineate")}
              </Button>
              {running ? (
                <Button variant="secondary" onClick={stopRun}>
                  {t("Stop")}
                </Button>
              ) : null}
            </div>
          </fieldset>

          {progress ? (
            <div className="px-4 pb-3">
              <div className="mb-1 flex justify-between text-[11px] text-muted">
                <span>{t(progress.template)}</span>
                <span>{progress.pct}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-black/10">
                <div className="h-full bg-blue transition-all" style={{ width: `${progress.pct}%` }} />
              </div>
            </div>
          ) : null}

          {result && orderedBoxes.length > 0 ? (
            <div className="border-t border-black/5 px-4 py-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="text-xs text-ink">
                  <span className="font-semibold">
                    {fillText(result.mode === "rows" ? "{n} rows" : "{n} plots", { n: orderedBoxes.length })}
                  </span>
                  <span className="ml-2 text-muted">
                    {t("Angle")}: {result.angleDeg.toFixed(1)}°
                  </span>
                  {fieldBook ? (
                    <span className="ml-2 text-muted">
                      · {fillText("{n} matched CSV rows", { n: matchedCsvCount })}
                    </span>
                  ) : null}
                </div>
                <label className="flex items-center gap-1.5 text-[11px] text-muted">
                  <input type="checkbox" checked={showLabels} onChange={(e) => setShowLabels(e.target.checked)} />
                  <span>{t("Show FID labels")}</span>
                </label>
              </div>

              {selectedBox ? (
                <div className="mb-2 flex items-center justify-between rounded-xl bg-black/[0.04] px-3 py-2 text-xs">
                  <span>
                    <strong>FID {selectedBox.fid}</strong> · {t("Row")} {selectedBox.row}, {t("Col")} {selectedBox.col} ·{" "}
                    {displayValue(selectedBox.areaM2, unit, true)} {unit}²
                    {selectedBox.extra.name ? ` · ${selectedBox.extra.name}` : ""}
                  </span>
                  <button
                    type="button"
                    onClick={deleteSelected}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>{t("Delete selected")}</span>
                  </button>
                </div>
              ) : null}

              <h2 className="mb-1.5 text-sm font-medium">{t("Export")}</h2>
              <div className="grid grid-cols-3 gap-1.5">
                <Button size="sm" variant="secondary" onClick={() => void handleExport("geojson")}>
                  <Download className="mr-1 h-3.5 w-3.5" />
                  {t("GeoJSON")}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => void handleExport("shp")}>
                  <Download className="mr-1 h-3.5 w-3.5" />
                  {t("Shapefile ZIP")}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => void handleExport("csv")}>
                  <Download className="mr-1 h-3.5 w-3.5" />
                  {t("Field book CSV")}
                </Button>
              </div>
            </div>
          ) : null}
        </section>
      </div>
    </main>
  );
}
