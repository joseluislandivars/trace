"use client";

import { createPortal } from "react-dom";
import { Crop, Info, Layers, Minus, Plus, RotateCw, Trash2, X } from "lucide-react";
import { Measure } from "@/components/map/measure";
import type { Map as FieldMap } from "maplibre-gl";
import proj4 from "proj4";
import { useEffect, useMemo, useRef, useState } from "react";
import { Toaster, toast } from "sonner";
import { AreaPill } from "@/components/area-pill";
import { LocalRun } from "@/components/local-run";
import { useLocalServerStopped } from "@/components/local-server-status";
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
import { displayValue, inputText, factor, type Unit } from "@/lib/units";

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
  return (
    <div className="file-row">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1 sm:flex-nowrap">
        <span className="shrink-0 text-sm">{label}</span>
        <span className="inline-flex shrink-0 text-muted" title={hint} aria-label={hint} tabIndex={0}>
          <Info size={14} />
        </span>
        {file && <span className="min-w-0 truncate text-xs text-muted max-sm:basis-full" title={file.name}>{file.name}</span>}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {file && onClear && (
          <button type="button" onClick={onClear} className="rounded-full p-1 text-muted hover:bg-black/5" aria-label={t("Remove") + " · " + label}>
            <X size={14} />
          </button>
        )}
        <label>
          <input className="sr-only" type="file" aria-label={label} accept={accept}
            onChange={event => {
              const file = event.target.files?.[0];
              if (file) onFile(file);
              event.target.value = "";
            }}
          />
          <span className="inline-flex h-8 cursor-pointer items-center rounded-full bg-black/5 px-3 text-[13px]">{file ? t("Replace") : t("Choose")}</span>
        </label>
      </div>
    </div>
  );
}

function Hint({ text }: { text: string }) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const close = () => setAnchor(null);
  const show = (button: HTMLButtonElement) => setAnchor(button.getBoundingClientRect());
  useEffect(() => {
    if (!anchor) return;
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [anchor]);
  return <span className="inline-flex align-middle" onMouseLeave={close}>
    <button type="button" aria-label={text} aria-expanded={!!anchor} className="inline-flex items-center justify-center text-muted"
      onMouseEnter={e => show(e.currentTarget)} onFocus={e => show(e.currentTarget)} onBlur={close}
      onKeyDown={e => { if (e.key === "Escape") close(); }}
      onClick={e => { e.preventDefault(); e.currentTarget.focus(); show(e.currentTarget); }}>
      <Info size={14} />
    </button>
    {anchor && createPortal(<span role="tooltip" className="hint-body" style={{
      left: Math.max(8, Math.min(innerWidth - 236, anchor.left - 100)),
      ...(anchor.top > 150 ? {bottom: innerHeight - anchor.top + 4} : {top: anchor.bottom + 4}),
    }}>{text}</span>, document.body)}
  </span>;
}

export function TraceApp() {
  useDocumentLanguage();
  const t = useT();
  const fillText = useFill();
  const serverStopped = useLocalServerStopped();

  const [unit, setUnit] = useState<Unit>("m");
  const [basemap, setBasemap] = useState<BasemapId>("satellite");
  const [mapMenuOpen, setMapMenuOpen] = useState(false);
  const [zoom, setZoom] = useState<{ dir: 1 | -1; n: number } | null>(null);
  const [fitImageId, setFitImageId] = useState(0);
  const [fitKey, setFitKey] = useState(0);

  const [rgbFile, setRgbFile] = useState<File | null>(null);
  const [chmFile, setChmFile] = useState<File | null>(null);
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [fieldBook, setFieldBook] = useState<ParsedFieldBook | null>(null);

  const [preview, setPreview] = useState<MapOverlayImage | null>(null);
  const [previewPct, setPreviewPct] = useState<number | null>(null);
  const [map, setMap] = useState<FieldMap | null>(null);
  const [tool, setTool] = useState<"rotate" | "draw" | "measure" | null>(null);
  const drawMode = tool === "draw";
  useEffect(() => {
    const cancel = (e: KeyboardEvent) => { if (e.key === "Escape") setTool(null); };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, []);
  const [areaCorners, setAreaCorners] = useState<Position[] | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  const [params, setParams] = useState<DelineateParams>(DEFAULT_PARAMS);
  const [startCorner, setStartCorner] = useState<StartCorner>("tl");
  const [numbering, setNumbering] = useState<NumberingOrder>("standard");
  const [exportCrs, setExportCrs] = useState<ExportCrs>("utm");
  const [showLabels, setShowLabels] = useState(true);

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ pct: number; template: string } | null>(null);
  const [result, setResult] = useState<DelineationResult | null>(null);
  const [boxes, setBoxes] = useState<DelineatedBox[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());

  const outputRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (result) outputRef.current?.scrollIntoView({ block: "nearest" });
  }, [result, selectedKeys]);

  const workerRef = useRef<Worker | null>(null);
  const previewWorkerRef = useRef<Worker | null>(null);

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      previewWorkerRef.current?.terminate();
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  function clearResult() {
    setResult(null);
    setBoxes([]);
    setSelectedKeys(new Set());
  }

  function chooseChm(file: File | null) {
    clearResult();
    setChmFile(file);
  }

  function chooseRgb(file: File | null) {
    clearResult();
    setRgbFile(file);
    setFitImageId(id => id + 1);
    previewWorkerRef.current?.terminate();
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreview(null);
    setPreviewPct(null);
    setAreaCorners(null);
    setTool(null);
    previewWorkerRef.current = null;
    if (!file) return;
    setPreviewPct(0);

    let firstFrame = true;
    const worker = new Worker(new URL("../workers/preview.worker.ts", import.meta.url));
    previewWorkerRef.current = worker;
    worker.onmessage = async (event: MessageEvent<null | { type: "progress"; percent: number } | { type: "frame"; blob: Blob; corners: [Position, Position, Position, Position]; percent: number; sourceWidth: number; sourceHeight: number } | { type: "rgba"; preview: { rgba: Uint8Array; width: number; height: number; corners: [Position, Position, Position, Position] }; percent: number; sourceWidth: number; sourceHeight: number }>) => {
      if (previewWorkerRef.current !== worker) return;
      const d = event.data;
      if (!d) {
        toast.error(t("Use a north-up RGB GeoTIFF with a projected coordinate system in metres."));
        setPreviewPct(null);
        return;
      }
      if (d.type === "progress") {
        setPreviewPct(d.percent);
        return;
      }
      if (d.type === "frame") {
        const url = URL.createObjectURL(d.blob);
        if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = url;
        setPreview({ url, coordinates: d.corners, rasterWidth: d.sourceWidth, rasterHeight: d.sourceHeight });
        setPreviewPct(d.percent >= 100 ? null : d.percent);
        if (firstFrame) {
          firstFrame = false;
          setFitKey((k) => k + 1);
        }
      } else if (d.type === "rgba") {
        try {
          const url = await rgbaToObjectUrl(d.preview.rgba, d.preview.width, d.preview.height);
          if (previewWorkerRef.current !== worker) { URL.revokeObjectURL(url); return; }
          if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
          previewUrlRef.current = url;
          setPreview({ url, coordinates: d.preview.corners, rasterWidth: d.sourceWidth, rasterHeight: d.sourceHeight });
          setPreviewPct(d.percent >= 100 ? null : d.percent);
          if (firstFrame) {
            firstFrame = false;
            setFitKey((k) => k + 1);
          }
        } catch {
          setPreviewPct(null);
        }
      }
    };
    worker.onerror = () => setPreviewPct(null);
    worker.postMessage(file);
  }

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
    return orderedBoxes.filter((b) => fieldBook.byFid.has(b.fid)).length;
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
            selected: selectedKeys.has(b.key) ? 1 : 0,
            label,
          },
          geometry: {
            type: "Polygon",
            coordinates: [b.ringNative.map(toLonLat)],
          },
        };
      }),
    };
  }, [result, orderedBoxes, selectedKeys]);

  const areaSummary = useMemo(() => summarizeAreas(mapFeatures.features), [mapFeatures]);
  const selectedBox = orderedBoxes.find(b => selectedKeys.has(b.key));

  function selectBox(key: string, wholeRow: boolean) {
    const row = orderedBoxes.find(b => b.key === key)?.row;
    setSelectedKeys(new Set(wholeRow ? orderedBoxes.filter(b => b.row === row).map(b => b.key) : [key]));
  }

  const csvRef = useRef<File | null>(null);
  async function handleCsvUpload(file: File | null) {
    csvRef.current = file;
    setFieldBook(null);
    setCsvFile(file);
    if (!file) {
      setFieldBook(null);
      return;
    }
    try {
      const text = await file.text();
      if (csvRef.current !== file) return;
      const parsed = parseFieldBook(text);
      setFieldBook(parsed);
    } catch {
      if (csvRef.current !== file) return;
      setCsvFile(null);
      toast.error(t("Use a CSV with a unique positive integer fid for each plot."));
    }
  }

  function runDelineation() {
    if (!rgbFile) {
      toast.error(t("Choose an RGB orthomosaic first."));
      return;
    }
    if ((params.plotLengthM != null || params.plotWidthM != null) &&
      (!(params.plotWidthM && params.plotLengthM) || params.plotWidthM <= 2 * params.edgeTrimM || params.plotLengthM < params.plotWidthM)) {
      toast.error(t("Enter both sides or leave both blank. Length must be at least the width. Width must exceed twice the trim."));
      return;
    }
    setTool(null);
    workerRef.current?.terminate();
    const worker = new Worker(new URL("../workers/delineate.worker.ts", import.meta.url));
    workerRef.current = worker;
    clearResult();
    setRunning(true);
    setProgress({ pct: 4, template: "Opening the mosaic" });
    setSelectedKeys(new Set());

    worker.onmessage = (event: MessageEvent<{ type: string; pct?: number; template?: string; result?: DelineationResult; message?: string }>) => {
      if (workerRef.current !== worker) return;
      const d = event.data;
      if (d.type === "progress" && d.template) {
        setProgress({ pct: d.pct ?? 0, template: d.template });
      } else if (d.type === "result" && d.result) {
        setResult(d.result);
        setBoxes(d.result.boxes);
        if (d.result.suggested && params.autoTune) {
          setParams((p) => ({
            ...p,
            sensitivity: d.result!.suggested!.sensitivity,
            minHeightM: d.result!.suggested!.minHeightM,
          }));
        }
        setRunning(false);
        setProgress(null);
        setFitKey((k) => k + 1);
        worker.terminate();
      } else if (d.type === "error") {
        worker.terminate();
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
      areaCorners,
      maxWorkingSize: params.mode === "rows" || params.plotWidthM ? 2400 : 1100,
    });
  }

  function stopRun() {
    workerRef.current?.terminate();
    workerRef.current = null;
    setRunning(false);
    setProgress(null);
  }

  function deleteSelected() {
    setBoxes((prev) => prev.filter((b) => !selectedKeys.has(b.key)));
    setSelectedKeys(new Set());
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
        onReady={setMap}
        rotating={tool === "rotate"}
        measuring={tool === "measure"}
        metric={unit === "m"}
        basemap={basemap}
        image={preview}
        detailFile={!running && previewPct === null ? rgbFile : null}
        features={mapFeatures}
        showLabels={showLabels}
        fitKey={fitKey}
        zoom={zoom}
        drawMode={drawMode}
        areaCorners={areaCorners}
        onAoiChange={(box) => {
          clearResult();
          setAreaCorners(box);
          setTool(null);
        }}
        onSelect={selectBox}
      />

      <div className="map-chrome">
        <div className="language-pill glass pointer-events-auto w-fit rounded-full p-[5px]">
          <LanguageToggle className="bg-transparent" />
        </div>
        <div className="map-toolbar w-fit pointer-events-auto flex gap-2">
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
            <IconButton label={t("Map style")} onClick={() => { setTool(null); setMapMenuOpen(!mapMenuOpen); }}>
              <Layers className="h-4 w-4" />
            </IconButton>
            <button type="button" title={t("Rotate map")} aria-label={t("Rotate map")} aria-pressed={tool === "rotate"}
              className="grid h-10 w-10 place-items-center rounded-xl hover:bg-black/5 aria-pressed:bg-blue/10 aria-pressed:text-blue"
              onClick={() => { setMapMenuOpen(false); setTool(tool === "rotate" ? null : "rotate"); }}>
              <RotateCw size={16} />
            </button>
            <Measure download={downloadBlob} key={unit + fitImageId} map={map} open={tool === "measure"} unit={unit}
              toggle={active => { setMapMenuOpen(false); setTool(active ? "measure" : null); }} />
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

          <fieldset disabled={running || serverStopped} className="flex flex-col">
            <div className="flex flex-col gap-1 px-4 py-2">
              <FileSlot
                label={t("RGB orthomosaic")}
                hint={t("GeoTIFF. RGB with red, green and blue as bands 1–3.")}
                file={rgbFile}
                accept=".tif,.tiff"
                onFile={chooseRgb}
                onClear={() => chooseRgb(null)}
              />
              <FileSlot
                label={t("CHM (optional)")}
                hint={t("GeoTIFF. Canopy height model in metres. Helps separate weeds or closed alleys.")}
                file={chmFile}
                accept=".tif,.tiff"
                onFile={chooseChm}
                onClear={() => chooseChm(null)}
              />
              <FileSlot
                label={t("Field book CSV (optional)")}
                hint={t("Match the CSV by fid. Choose where numbering starts below.")}
                file={csvFile}
                accept=".csv,text/csv"
                onFile={(f) => void handleCsvUpload(f)}
                onClear={() => void handleCsvUpload(null)}
              />
              <div className="flex items-center justify-between pt-0.5">
                <p className="text-[11px] leading-snug text-muted pr-2">
                  {t("Match the CSV by fid. Choose where numbering starts below.")}
                </p>
                <a
                  href="/sample/fieldbook_template.csv"
                  download="fieldbook_template.csv"
                  className="shrink-0 text-[11px] font-medium text-blue hover:underline"
                >
                  {t("CSV template")}
                </a>
              </div>
              <p className="pt-1 text-[11px] text-muted">
                {t("Use Parcel to align boundaries across flights.")}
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
                    onClick={() => { if (params.mode !== m) clearResult(); setParams((p) => ({ ...p, mode: m })); }}
                    className={`h-8 rounded-full px-3 text-[13px] font-medium transition-colors ${
                      params.mode === m
                        ? "bg-blue text-white"
                        : "bg-black/5 text-ink hover:bg-black/10"
                    }`}
                  >
                    {t(m === "plots" ? "Plots" : "Rows")}
                  </button>
                ))}
              </div>
              <p className="mt-1 text-[11px] text-muted">
                {t(
                  tool === "rotate" ? "Drag up to rotate clockwise or down to rotate counterclockwise. Hold Shift for finer control." : params.mode === "plots"
                    ? "Right-drag up or down to rotate. Select only the trial to exclude border rows."
                    : "Select just the trial. Shared alleys split rows into segments. Shift-click to select a whole row.",
                )}
              </p>
              <div className="mt-2 flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!preview}
                  onClick={() => setTool(drawMode ? null : "draw")}
                  className={drawMode ? "bg-blue text-white ring-1 ring-blue" : "border border-blue/30 bg-blue/8 font-medium text-blue hover:bg-blue/15"}
                >
                  <Crop className="mr-1 h-3.5 w-3.5" />
                  {drawMode ? t("Drag on mosaic…") : areaCorners ? t("Redraw area") : t("Select area")}
                </Button>
                {areaCorners ? (
                  <button
                    type="button"
                    onClick={() => { clearResult(); setAreaCorners(null); setTool(null); }}
                    className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] text-muted hover:bg-black/5 hover:text-ink"
                  >
                    <X className="h-3 w-3" />
                    {t("Clear area")}
                  </button>
                ) : previewPct != null ? (
                  <span className="text-[11px] text-muted">{serverStopped ? t("Stopped") : `${t("Previewing mosaic")} ${Math.round(previewPct)}%`}</span>
                ) : null}
              </div>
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

            <details className="mx-4 my-1 rounded-2xl bg-black/[0.03] px-3 py-2 text-sm">
              <summary className="cursor-pointer">{t("Advanced")}</summary>
              <div onChange={clearResult}>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-ink">
                  <label htmlFor="autoTune" className="flex items-center gap-1.5">
                    <input id="autoTune"
                      type="checkbox"
                      checked={params.autoTune}
                      onChange={(e) => setParams((p) => ({ ...p, autoTune: e.target.checked }))}
                    />
                    <span>{t("Auto settings")} <Hint text={t("Estimate vegetation sensitivity and minimum height from this flight. Entered plot dimensions still apply.")} /></span>
                  </label>
                  <label htmlFor="uniformSize" className="flex items-center gap-1.5">
                    <input id="uniformSize"
                      type="checkbox"
                      checked={params.uniformSize}
                      onChange={(e) => setParams((p) => ({ ...p, uniformSize: e.target.checked }))}
                    />
                    <span>{t("Uniform plot size")} <Hint text={t("Use one size for all plots. With dimensions, use the entered sides, limited by the nearest plot spacing.")} /></span>
                  </label>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {(["plotLengthM", "plotWidthM"] as const).map(name => {
                    const side = name === "plotLengthM" ? t("Plot length") : t("Plot width");
                    const value = params[name];
                    return <label htmlFor={name} className="field" key={name}>
                      <span>{side} ({unit}) <Hint text={t(name === "plotLengthM"
                        ? "Measure the long side of one plot without the alley. Leave both sides blank for automatic detection."
                        : "Measure the short side without the alley. Trace checks both orientations and looks for gaps at this scale.")} /></span>
                      <input id={name} type="number" aria-label={side} step="any" min="0" placeholder={t("Auto")}
                        value={value == null ? "" : inputText(value, factor(unit))}
                        onChange={e => {
                          const metres = e.target.value === "" ? null : Number(e.target.value) / factor(unit);
                          setParams(p => ({ ...p, [name]: metres }));
                        }} />
                    </label>;
                  })}
                  <label htmlFor="sensitivity" className="field">
                    <span>{t("Vegetation sensitivity")} <Hint text={t("Lower values include more green pixels. Higher values exclude weak green signals. Range 0.4 to 2.")} /></span>
                    <input id="sensitivity"
                      type="number"
                      step="any"
                      min="0.4"
                      max="2.0"
                      value={params.sensitivity || ""}
                      onChange={(e) => setParams((p) => ({ ...p, autoTune: false, sensitivity: Number(e.target.value) }))}
                    />
                  </label>
                  <label htmlFor="minHeightM" className="field">
                    <span>{t("Min height")} ({unit}) <Hint text={t("Ignore plants below this height when a canopy height model is available. Zero disables the cutoff.")} /></span>
                    <input id="minHeightM"
                      type="number"
                      step="any"
                      min="0"
                      value={inputText(params.minHeightM, factor(unit))}
                      onChange={(e) => setParams((p) => ({ ...p, autoTune: false, minHeightM: Math.max(0, Number(e.target.value) || 0) / factor(unit) }))}
                    />
                  </label>
                  <label htmlFor="edgeTrimM" className="field">
                    <span>{t("Edge trim")} ({unit}) <Hint text={t("Move every boundary inward by this distance on each side. Zero keeps the full outline.")} /></span>
                    <input id="edgeTrimM"
                      type="number"
                      step="any"
                      min="0"
                      value={inputText(params.edgeTrimM, factor(unit))}
                      onChange={(e) => setParams((p) => ({ ...p, edgeTrimM: Math.max(0, Number(e.target.value) || 0) / factor(unit) }))}
                    />
                  </label>
                  <label htmlFor="angleOverrideDeg" className="field">
                    <span>{t("Angle override (deg)")} <Hint text={t("Clockwise angle from horizontal in the original image. Leave blank to detect it. Rotating the map only changes the view.")} /></span>
                    <input id="angleOverrideDeg"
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
                  <label htmlFor="exportCrs" className="field">
                    <span>{t("Output CRS")} <Hint text={t("Mosaic CRS keeps both exports in the mosaic coordinates. Auto uses longitude and latitude for GeoJSON only.")} /></span>
                    <select id="exportCrs" value={exportCrs} onChange={(e) => { e.stopPropagation(); setExportCrs(e.target.value as ExportCrs); }}>
                      <option value="utm">{t("Mosaic CRS")}</option>
                      <option value="auto">{t("Auto")}</option>
                      <option value="epsg4326">{t("EPSG:4326 (Lat/Lon)")}</option>
                    </select>
                  </label>
                </div>
              </div>
            </details>
          </fieldset>

          <div className="flex items-center gap-2 px-4 py-3">
            <Button className="flex-1" variant={running && !serverStopped ? "secondary" : "primary"} onClick={running ? stopRun : runDelineation} disabled={serverStopped || !rgbFile || drawMode || (!params.autoTune && (params.sensitivity < 0.4 || params.sensitivity > 2))}>
              {serverStopped ? t("Stopped") : running ? t("Stop") : t("Delineate")}
            </Button>
          </div>
          <div ref={outputRef}>
            {result?.warning && (
              <p role="status" className="px-4 pb-3 text-sm text-amber-900">
                {t(result.warning === "sparse"
                  ? "Green cover is sparse. If plants are still small, wait for the next flight before tracing boundaries."
                  : !params.plotWidthM
                  ? "Check the plot count. Select only the trial. If plots merge, measure one and enter its length and width under Advanced."
                  : "Check the spacing and plot count. Select just the trial and try again if boundaries are missing or merged.")}
              </p>
            )}
            {result?.suggestRows && result.mode === "plots" ? (
              <div role="status" className="px-4 pb-3">
                <p className="text-sm text-amber-900">
                  {t("These look like narrow crop rows. Try Rows mode for better results.")}
                </p>
                <Button
                  size="sm"
                  className="mt-2"
                  disabled={serverStopped}
                  onClick={() => {
                    clearResult();
                    setParams((p) => ({ ...p, mode: "rows" }));
                  }}
                >
                  {t("Switch to Rows")}
                </Button>
              </div>
            ) : null}

            {progress ? (
              <div className="px-4 pb-3" role="status">
                {serverStopped ? (
                  <div className="text-[11px] text-muted">{t("Stopped")}</div>
                ) : (
                  <>
                    <div className="mb-1 flex justify-between text-[11px] text-muted">
                      <span>{t(progress.template)}</span>
                      <span>{progress.pct}%</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-black/10">
                      <div className="h-full bg-blue transition-all" style={{ width: `${progress.pct}%` }} />
                    </div>
                  </>
                )}
              </div>
            ) : serverStopped ? (
              <div className="px-4 pb-3 text-[11px] text-muted" role="status">{t("Stopped")}</div>
            ) : null}

            {result && orderedBoxes.length > 0 ? (
              <div className="border-t border-black/5 px-4 py-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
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
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-1 rounded-xl bg-black/[0.04] px-3 py-2 text-xs">
                    {selectedKeys.size > 1 ? (
                      <span>{t("Row")} {selectedBox.row} · {fillText("{n} selected", { n: selectedKeys.size })}</span>
                    ) : <span>
                      <strong>FID {selectedBox.fid}</strong> · {t("Row")} {selectedBox.row}, {t("Col")} {selectedBox.col} ·{" "}
                      {displayValue(selectedBox.areaM2, unit, true)?.toFixed(2)} {unit}²
                      {selectedBox.extra.name ? ` · ${selectedBox.extra.name}` : ""}
                    </span>}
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
                <div className="grid grid-cols-[1fr_auto_1fr] gap-1.5">
                  <Button size="sm" variant="secondary" disabled={serverStopped} onClick={() => void handleExport("geojson")}>
                    <span className="whitespace-nowrap">{t("GeoJSON")}</span>
                  </Button>
                  <Button size="sm" variant="secondary" disabled={serverStopped} onClick={() => void handleExport("shp")}>
                    <span className="whitespace-nowrap">{t("Shapefile ZIP")}</span>
                  </Button>
                  <Button size="sm" variant="secondary" disabled={serverStopped} onClick={() => void handleExport("csv")}>
                    <span className="whitespace-nowrap">CSV</span>
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        </section>
      </div>
    </main>
  );
}
