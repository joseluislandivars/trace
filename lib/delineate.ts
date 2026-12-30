import { isGreen } from "@/lib/canopeo";
import type { Crs } from "@/lib/crs";
import type { Position } from "@/lib/geometry";
import { narrowRowsDominate } from "@/lib/narrow-rows";

export type LayoutMode = "plots" | "rows";
export type StartCorner = "tl" | "tr" | "bl" | "br";
export type NumberingOrder = "standard" | "serpentine";

export type DelineateParams = {
  mode: LayoutMode;
  /** Automatically tune sensitivity, min height, and min area from the uploaded mosaic/CHM. */
  autoTune: boolean;
  /** Enforce identical width and height across every detected plot (or identical row thickness in rows mode). */
  uniformSize: boolean;
  /** Threshold multiplier around Otsu (0.6 = more canopy, 1.4 = stricter canopy). */
  sensitivity: number;
  /** Minimum canopy height in metres when a CHM is supplied. */
  minHeightM: number;
  /** Minimum alley/row gap width in pixels on the working grid (0 = auto). */
  minGapPx: number;
  /** Edge trim applied inward to each detected box in metres (0 = tight). */
  edgeTrimM: number;
  /** Minimum feature area in square metres. */
  minAreaM2: number;
  /** Optional nominal sides in metres, excluding alleys. */
  plotLengthM: number | null;
  plotWidthM: number | null;
  /** Optional manual orientation override in degrees (−45..45). null = auto. */
  angleOverrideDeg: number | null;
};

export const DEFAULT_PARAMS: DelineateParams = {
  mode: "plots",
  autoTune: true,
  uniformSize: true,
  sensitivity: 0.85,
  minHeightM: 0.02,
  minGapPx: 0,
  edgeTrimM: 0,
  minAreaM2: 0.5,
  plotLengthM: null,
  plotWidthM: null,
  angleOverrideDeg: null,
};

export type DelineatedBox = {
  key: string;
  fid: number;
  row: number;
  col: number;
  ringNative: Position[];
  centerNative: Position;
  areaM2: number;
  lengthM: number;
  widthM: number;
  extra: Record<string, string | number | null>;
};

export type WorkingGrid = {
  width: number;
  height: number;
  rgb: Uint8Array;
  valid: Uint8Array;
  chm?: Float32Array | null;
  originX: number;
  originY: number;
  pixelSizeX: number;
  pixelSizeY: number;
};

export type SuggestedStats = {
  sensitivity: number;
  minHeightM: number;
  minAreaM2: number;
  canopyPct: number;
  chmP90M: number | null;
};

export type DelineationResult = {
  angleDeg: number;
  mode: LayoutMode;
  crs: Crs;
  boxes: DelineatedBox[];
  workingWidth: number;
  workingHeight: number;
  usedChm: boolean;
  hasGeoreference: boolean;
  suggested?: SuggestedStats;
  warning: "sparse" | "uncertain" | null;
  /** Plots mode only: narrow parallel crop rows dominate the canopy. */
  suggestRows: boolean;
};

/** Compute ExG (Excess Green) normalized index for a pixel in [−1, 2]. */
export function computeExg(r: number, g: number, b: number): number {
  const sum = r + g + b;
  if (sum <= 1) return -1;
  const rn = r / sum;
  const gn = g / sum;
  const bn = b / sum;
  return 2 * gn - rn - bn;
}

/** Otsu threshold for a Float32Array over valid mask pixels. */
export function otsuThreshold(values: Float32Array, valid: Uint8Array, bins = 128): number {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < values.length; i++) {
    if (!valid[i]) continue;
    const v = values[i];
    if (!Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return 0.1;

  const hist = new Float64Array(bins);
  const scale = (bins - 1) / (max - min);
  let total = 0;
  for (let i = 0; i < values.length; i++) {
    if (!valid[i]) continue;
    const v = values[i];
    if (!Number.isFinite(v)) continue;
    const b = Math.min(bins - 1, Math.max(0, Math.round((v - min) * scale)));
    hist[b]++;
    total++;
  }
  if (total === 0) return (min + max) / 2;

  let sumAll = 0;
  for (let b = 0; b < bins; b++) sumAll += b * hist[b];

  let wB = 0;
  let sumB = 0;
  let bestVar = -1;
  let bestBin = Math.floor(bins / 2);

  for (let b = 0; b < bins; b++) {
    wB += hist[b];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += b * hist[b];
    const mB = sumB / wB;
    const mF = (sumAll - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > bestVar) {
      bestVar = between;
      bestBin = b;
    }
  }
  return min + (bestBin / (bins - 1)) * (max - min);
}

/**
 * Inspect the uploaded mosaic/AOI (and optional CHM) to automatically suggest
 * sensitivity, minimum height, and minimum area — tuned for both small seedlings
 * and tall closed canopies.
 */
export function suggestParams(grid: WorkingGrid): SuggestedStats {
  const n = grid.width * grid.height;
  const exg = new Float32Array(n);
  let validCount = 0;
  for (let i = 0; i < n; i++) {
    if (!grid.valid[i]) {
      exg[i] = -1;
      continue;
    }
    const j = i * 3;
    exg[i] = computeExg(grid.rgb[j], grid.rgb[j + 1], grid.rgb[j + 2]);
    validCount++;
  }
  const thresh = Math.max(0.02, otsuThreshold(exg, grid.valid));
  let canopyCount = 0;
  for (let i = 0; i < n; i++) {
    if (grid.valid[i] && exg[i] >= thresh) canopyCount++;
  }
  const canopyPct = validCount > 0 ? (canopyCount / validCount) * 100 : 0;

  let chmP90M: number | null = null;
  let minHeightM = 0.02;
  if (grid.chm && grid.chm.length === n) {
    const sample: number[] = [];
    const stride = Math.max(1, Math.floor(n / 12000));
    for (let i = 0; i < n; i += stride) {
      const h = grid.chm[i];
      if (grid.valid[i] && Number.isFinite(h) && h > -0.2 && h < 15) {
        sample.push(h);
      }
    }
    if (sample.length >= 20) {
      sample.sort((a, b) => a - b);
      chmP90M = sample[Math.floor(sample.length * 0.9)];
      if (chmP90M < 0.12) minHeightM = 0.0; // Very short plants: don't cut canopy by height
      else if (chmP90M < 0.3) minHeightM = 0.02;
      else minHeightM = Math.round(Math.min(0.18, chmP90M * 0.18) * 100) / 100;
    }
  }

  // Sparse/small plants → lower sensitivity so faint green rows stay intact.
  const sensitivity = canopyPct < 20 ? 0.72 : canopyPct < 40 ? 0.85 : 1.0;
  const fieldAreaM2 =
    grid.width * Math.abs(grid.pixelSizeX) * grid.height * Math.abs(grid.pixelSizeY);
  const minAreaM2 = Math.max(0.25, Math.round(Math.min(2.0, fieldAreaM2 * 0.002) * 100) / 100);

  return {
    sensitivity,
    minHeightM,
    minAreaM2,
    canopyPct: Math.round(canopyPct * 10) / 10,
    chmP90M: chmP90M != null ? Math.round(chmP90M * 100) / 100 : null,
  };
}

/** Build a binary canopy mask from RGB (ExG) + optional CHM height gate. */
export function buildCanopyMask(grid: WorkingGrid, params: DelineateParams): Uint8Array {
  const n = grid.width * grid.height;
  const exg = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (!grid.valid[i]) {
      exg[i] = -1;
      continue;
    }
    const j = i * 3;
    exg[i] = computeExg(grid.rgb[j], grid.rgb[j + 1], grid.rgb[j + 2]);
  }
  const baseThresh = otsuThreshold(exg, grid.valid);
  const thresh = Math.max(0.015, baseThresh * params.sensitivity);

  const mask = new Uint8Array(n);
  const chm = grid.chm;
  const hasChm = Boolean(chm && chm.length === n && params.minHeightM > 0);
  for (let i = 0; i < n; i++) {
    if (!grid.valid[i]) continue;
    // Use Plot's Canopeo rule to reject warm soil in automatic mode.
    const j = 3 * i;
    const greenOk = exg[i] >= thresh && (!params.autoTune ||
      isGreen(grid.rgb[j], grid.rgb[j + 1], grid.rgb[j + 2]));
    if (hasChm && chm) {
      const h = chm[i];
      const hValid = Number.isFinite(h) && h > -0.5 && h < 20;
      const heightOk = hValid && h >= params.minHeightM;
      mask[i] = hValid ? (greenOk && heightOk ? 1 : 0) : (greenOk ? 1 : 0);
    } else {
      mask[i] = greenOk ? 1 : 0;
    }
  }
  return mask;
}

/** Concentration in both projections distinguishes plot alleys from the field outline.
 * Sample by foreground index instead of a regular pixel lattice (which favours 0°).
 */
export function estimateOrientation(mask: Uint8Array, w: number, h: number, rows = false): number {
  const count = mask.reduce((sum, value) => sum + value, 0);
  if (count < 20) return 0;
  const stride = Math.ceil(count / 80000);
  const xs: number[] = [], ys: number[] = [];
  let index = 0;
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || index++ % stride) continue;
    xs.push(i % w + 0.5 - w / 2);
    ys.push(Math.floor(i / w) + 0.5 - h / 2);
  }
  const half = Math.ceil(Math.hypot(w, h) / 2) + 2;
  // Score row direction in separate strips so staggered blocks cannot
  // cancel one another in a single projection across the whole field.
  const strips = rows ? 8 : 1;
  const px = Array.from({ length: strips }, () => new Uint32Array(2 * half));
  const py = Array.from({ length: strips }, () => new Uint32Array(2 * half));
  const acrossX = xs.map(x => Math.floor((x / w + 0.5) * strips));
  const acrossY = ys.map(y => Math.floor((y / h + 0.5) * strips));
  function energy(p: Uint32Array) {
    let sum = 0;
    if (rows) {
      // Subtract the local background so large blocks and the trial
      // outline do not dominate the response from narrow parallel rows.
      const radius = Math.max(3, Math.round(Math.min(w, h) / 45));
      let local = 0;
      for (let i = 0; i < radius; i++) local += p[i];
      for (let i = 0; i < p.length; i++) {
        local += (p[i + radius] ?? 0) - (p[i - radius - 1] ?? 0);
        const contrast = (p[i-1] ?? 0) + p[i] + (p[i+1] ?? 0) - 3 * local / (2 * radius + 1);
        sum += contrast * contrast;
      }
      return sum;
    }
    for (let i = 1; i < p.length - 1; i++) sum += (p[i-1] + p[i] + p[i+1]) ** 2;
    return sum;
  }
  let best = -1, angle = 0;
  function score(deg: number) {
    const rad = deg * Math.PI / 180;
    const c = Math.cos(rad), s = Math.sin(rad);
    for (const p of px) p.fill(0);
    for (const p of py) p.fill(0);
    for (let i = 0; i < xs.length; i++) {
      px[acrossY[i]][Math.floor(xs[i] * c + ys[i] * s + half)]++;
      py[acrossX[i]][Math.floor(ys[i] * c - xs[i] * s + half)]++;
    }
    const x = px.reduce((sum, p) => sum + energy(p), 0);
    const y = py.reduce((sum, p) => sum + energy(p), 0);
    const value = rows ? Math.max(x, y) : x * y;
    if (value > best) {
      best = value;
      angle = rows && x > y ? deg + (deg < 0 ? 90 : -90) : deg;
    }
  }
  for (let d = -45; d < 45; d++) score(d);
  const coarse = angle;
  for (let k = -10; k <= 10; k++) score(coarse + k / 10);
  if (!rows && Math.abs(angle) > 45) angle -= Math.sign(angle) * 90;
  return Math.round(angle * 10) / 10;
}

type Segment = { start: number; end: number };

function findSegments(profile: Float32Array, minVal: number, minLen: number, maxBridge: number): Segment[] {
  const raw: Segment[] = [];
  let inRun = false;
  let start = 0;
  for (let i = 0; i < profile.length; i++) {
    const on = profile[i] >= minVal;
    if (on && !inRun) {
      inRun = true;
      start = i;
    } else if (!on && inRun) {
      raw.push({ start, end: i - 1 });
      inRun = false;
    }
  }
  if (inRun) raw.push({ start, end: profile.length - 1 });

  const merged: Segment[] = [];
  for (const seg of raw) {
    const prev = merged[merged.length - 1];
    if (prev && seg.start - prev.end - 1 < maxBridge) {
      prev.end = seg.end;
    } else {
      merged.push({ ...seg });
    }
  }
  return merged.filter((s) => s.end - s.start + 1 >= minLen);
}

function smooth1D(src: Float32Array, radius: number): Float32Array {
  if (radius <= 0) return src;
  const out = new Float32Array(src.length);
  for (let i = 0; i < src.length; i++) {
    const a = Math.max(0, i - radius);
    const b = Math.min(src.length - 1, i + radius);
    let s = 0;
    for (let j = a; j <= b; j++) s += src[j];
    out[i] = s / (b - a + 1);
  }
  return out;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function rotatePoint(x: number, y: number, cx: number, cy: number, rad: number): [number, number] {
  const dx = x - cx;
  const dy = y - cy;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return [dx * cos - dy * sin + cx, dx * sin + dy * cos + cy];
}

const span = (s: Segment) => s.end - s.start + 1;
const midpoint = (s: Segment) => (s.start + s.end + 1) / 2;

function bands(profile: Float32Array, fraction: number, size: number, gap: number, uniform: boolean) {
  const smoothed = smooth1D(profile, 1);
  const peak = smoothed.reduce((a, b) => Math.max(a, b), 0);
  const runs = findSegments(smoothed, Math.max(2, fraction * peak), Math.max(4, Math.round(size * 0.009)), gap);
  if (!uniform || runs.length < 3) return runs;
  const typical = median(runs.map(span));
  const similar = runs.filter(s => span(s) >= typical * 0.52 && span(s) <= typical * 1.7);
  if (similar.length < 4) return similar;
  const distances = similar.slice(1).map((s, i) => midpoint(s) - midpoint(similar[i]));
  const limit = 2.2 * median(distances);
  // Exclude isolated vegetation, without closing real gaps between blocks.
  return similar.filter((_, i) => distances[i - 1] <= limit || distances[i] <= limit);
}

// Limit uniform sizes to the tightest spacing. Shared axes keep neighbouring
// polygons disjoint even with asymmetric canopy or unequal alley widths.
function dimensions(runs: Segment[], uniform: boolean, target?: number) {
  let common = target ?? median(runs.map(span));
  for (let i = 1; i < runs.length; i++) common = Math.min(common, midpoint(runs[i]) - midpoint(runs[i - 1]) - 0.5);
  return runs.map(s => ({ ...s, mid: midpoint(s), size: uniform ? common : span(s) }));
}

// Evaluate several canopy cutoffs at the measured scale. A shallow valley
// between plots can disappear when the gap tolerance scales with the entire
// field. Only keep bands supported by the image, never subdivide a solid block.
function measuredBands(profile: Float32Array, target: number) {
  let best: Segment[] = [], score = 0;
  if (target < 2 || target > profile.length * 1.5) return { runs: best, score };
  const smoothed = smooth1D(profile, Math.floor(target * 0.05));
  const peak = smoothed.reduce((a, b) => Math.max(a, b), 0);
  const contrast = smoothed.map((value, i) => {
    const r = Math.round(target * 0.97);
    let low = Infinity, high = 0;
    for (let j = Math.max(0, i - r); j <= Math.min(i + r, profile.length - 1); j++) {
      low = Math.min(low, smoothed[j]);
      high = Math.max(high, smoothed[j]);
    }
    return value >= Math.max(2, 0.15 * peak) && high - low > peak * 0.055 ? (value - low) / (high - low) : 0;
  });
  for (const level of [0.45, 0.3, 0.55, 0.2, 0.65, 0.75, 0.85]) {
    const candidates = findSegments(contrast, level,
      Math.max(2, Math.round(0.35 * target)), Math.max(1, Math.round(target * 0.09)));
    const runs: Segment[] = [];
    for (const band of candidates) {
      if (span(band) > target * 1.55) continue;
      // A broad plateau can have two high-contrast edges but no alley.
      const middle = smoothed[Math.floor(midpoint(band))];
      const reach = Math.ceil(0.85 * target);
      const left = smoothed.subarray(Math.max(0, band.start - reach), band.start);
      const right = smoothed.subarray(band.end + 1, band.end + 1 + reach);
      const dips = (values: Float32Array) => !values.length || values.some(v => v < middle - peak * 0.04);
      if (!dips(left) || !dips(right)) continue;
      const prev = runs.at(-1);
      if (prev && midpoint(band) - midpoint(prev) < target * 0.8) {
        if (Math.abs(span(band) - target) < Math.abs(span(prev) - target)) runs[runs.length - 1] = band;
      } else runs.push(band);
    }
    const support = runs.reduce((sum, s) => sum + Math.min(span(s) / target, target / span(s)), 0);
    if (support > score) { score = support; best = runs; }
  }
  return { runs: best, score };
}

// Estimate spacing from the observed centres, tolerating missing bands.
// Require broad agreement before filling internal gaps. Each proposed cell
// must still pass the vegetation check below. Never extend past the trial.
function regularBands(profile: Float32Array, runs: Segment[], target: number) {
  if (runs.length < 6) return runs;
  const centers = runs.map(midpoint);
  const spacing = median(centers.slice(1).map((x, i) => x - centers[i]));
  if (spacing < 0.92 * target || spacing > 2.4 * target) return runs;
  let step = spacing, offset = 0, best = 0;
  // Scan a narrow interval around the median pitch. Coherent bands
  // have nearly the same phase, even when several gaps are wider.
  for (let i = -60; i <= 60; i++) {
    const pitch = spacing * (1 + i * 0.0025);
    const frequency = 2 * Math.PI / pitch;
    let x = 0, y = 0;
    for (const center of centers) {
      x += Math.cos(center * frequency);
      y += Math.sin(center * frequency);
    }
    const agreement = Math.hypot(x, y) / centers.length;
    if (agreement > best) {
      best = agreement;
      step = pitch;
      offset = Math.atan2(y, x) / frequency;
    }
  }
  if (best < 0.76 || step < 0.92 * target) return runs;
  const half = Math.min(median(runs.map(span)), step - 1) / 2;
  const peak = profile.reduce((a, b) => Math.max(a, b), 0);
  const supported = centers.filter((x, i) => x - centers[i - 1] <= 2.2 * step || centers[i + 1] - x <= 2.2 * step);
  if (supported.length < 0.75 * runs.length) return runs;
  const first = Math.round((supported[0] - offset) / step);
  const last = Math.round((supported.at(-1)! - offset) / step);
  const regular: Segment[] = [];
  for (let k = first; k <= last; k++) {
    const center = offset + k * step;
    const start = Math.round(center - half), end = Math.round(center + half) - 1;
    if (start < 0 || end >= profile.length) continue;
    let sum = 0;
    for (let j = start; j <= end; j++) sum += profile[j];
    if (sum >= peak * 0.28 * (end - start + 1)) regular.push({ start, end });
  }
  return regular.length >= 0.85 * runs.length ? regular : runs;
}

function measuredLayout(x: Float32Array, y: Float32Array, length: number, width: number, dx: number, dy: number) {
  function tryAxes(across: number, down: number) {
    const cols = measuredBands(x, across / dx), rows = measuredBands(y, down / dy);
    return { cols: cols.runs, rows: rows.runs, score: cols.score * rows.score, x: across / dx, y: down / dy };
  }
  const horizontal = tryAxes(length, width), vertical = tryAxes(width, length);
  return horizontal.score >= vertical.score ? horizontal : vertical;
}

// Thin parallel rows may be narrower than the field-wide minimum band
// width. Estimate their pitch from repeated peaks without bridging alleys.
function repeatedRows(profile: Float32Array, uniform: boolean) {
  const signal = smooth1D(profile, 1);
  const peak = signal.reduce((a, b) => Math.max(a, b), 0);
  if (peak < 4) return null;
  for (const level of [0.26, 0.38, 0.5, 0.62]) {
    const runs = findSegments(signal, level * peak, 2, 1);
    if (runs.length < 8) continue;
    const gaps = runs.slice(1).map((s, i) => midpoint(s) - midpoint(runs[i]));
    const pitch = median(gaps);
    const thickness = median(runs.map(span));
    if (pitch < 4 || thickness > pitch * 0.88 || gaps.filter(g => Math.abs(g - pitch) <= pitch * 0.2).length < gaps.length * 0.72) continue;
    const similar = runs.filter(s => span(s) >= 0.4 * thickness && span(s) <= 1.6 * thickness);
    if (similar.length < 0.75 * runs.length) continue;
    return uniform ? regularBands(profile, similar, pitch * 0.7) : similar;
  }
  return null;
}

/**
 * Core delineation algorithm on a pre-prepared WorkingGrid.
 * Uses joint row-band and global column-band projection with uniform plot sizing
 * so sparse/small plots still receive clean, identical-size boundaries.
 */
export function delineateGrid(
  grid: WorkingGrid,
  inputParams: DelineateParams,
  crs: Crs,
  order: { startCorner: StartCorner; numbering: NumberingOrder } = { startCorner: "tl", numbering: "standard" },
): DelineationResult {
  const { width: w, height: h } = grid;
  const suggested = suggestParams(grid);
  const params: DelineateParams = inputParams.autoTune
    ? {
        ...inputParams,
        sensitivity: suggested.sensitivity,
        minHeightM: suggested.minHeightM,
        minAreaM2: suggested.minAreaM2,
      }
    : inputParams;

  const mask = buildCanopyMask(grid, params);
  const angleDeg =
    params.angleOverrideDeg != null && Number.isFinite(params.angleOverrideDeg)
      ? params.angleOverrideDeg
      : estimateOrientation(mask, w, h, params.mode === "rows");

  const rad = (angleDeg * Math.PI) / 180;
  const cx = w / 2;
  const cy = h / 2;

  const corners: [number, number][] = [
    rotatePoint(0, 0, cx, cy, -rad),
    rotatePoint(w, 0, cx, cy, -rad),
    rotatePoint(w, h, cx, cy, -rad),
    rotatePoint(0, h, cx, cy, -rad),
  ];
  const minRX = Math.floor(Math.min(...corners.map((c) => c[0])));
  const maxRX = Math.ceil(Math.max(...corners.map((c) => c[0])));
  const minRY = Math.floor(Math.min(...corners.map((c) => c[1])));
  const maxRY = Math.ceil(Math.max(...corners.map((c) => c[1])));
  const rw = Math.max(1, maxRX - minRX);
  const rh = Math.max(1, maxRY - minRY);

  const rotMask = new Uint8Array(rw * rh);
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  for (let ry = 0; ry < rh; ry++) {
    const dy = ry + 0.5 + minRY - cy;
    const rowOff = ry * rw;
    for (let rx = 0; rx < rw; rx++) {
      const dx = rx + 0.5 + minRX - cx;
      const sx = Math.floor(dx * cos - dy * sin + cx);
      const sy = Math.floor(dx * sin + dy * cos + cy);
      if (sx >= 0 && sx < w && sy >= 0 && sy < h) {
        rotMask[rowOff + rx] = mask[sy * w + sx];
      }
    }
  }

  const yProfile = new Float32Array(rh);
  for (let i = 0; i < rotMask.length; i++) {
    if (rotMask[i]) yProfile[Math.floor(i / rw)]++;
  }
  const size = Math.min(w, h);
  const gap = params.minGapPx || Math.max(2, Math.round(size * 0.004));
  const dense = suggested.canopyPct > 20;
  const { plotLengthM, plotWidthM } = params;
  const guided = plotLengthM != null && plotWidthM != null;
  const repeated = params.mode === "rows" && !guided ? repeatedRows(yProfile, params.uniformSize) : null;
  const autoRows = guided ? [{ start: 0, end: rh - 1 }] :
    repeated ?? bands(yProfile, dense ? 0.4 : 0.145, size, gap, params.uniformSize);
  const xProfile = new Float32Array(rw);
  for (const band of autoRows) {
    for (let y = band.start; y <= band.end; y++) {
      for (let x = 0; x < rw; x++) xProfile[x] += rotMask[y * rw + x];
    }
  }
  const dxM = Math.hypot(grid.pixelSizeX * cos, grid.pixelSizeY * sin);
  const dyM = Math.hypot(grid.pixelSizeX * sin, grid.pixelSizeY * cos);
  const layout = guided ? measuredLayout(xProfile, yProfile, plotLengthM, plotWidthM, dxM, dyM) : null;
  if (layout && params.uniformSize) {
    layout.rows = regularBands(yProfile, layout.rows, layout.y);
    layout.cols = regularBands(xProfile, layout.cols, layout.x);
  }
  const rowBands = layout?.rows ?? autoRows;
  const colBands = layout?.cols ?? bands(xProfile, repeated ? 0.35 : dense ? 0.51 : 0.26, size, gap, params.uniformSize);
  const avgPxM = (Math.abs(grid.pixelSizeX) + Math.abs(grid.pixelSizeY)) / 2;
  const trim = Math.max(0, params.edgeTrimM / avgPxM);
  const rawRects: Array<{ x0: number; y0: number; x1: number; y1: number; bandIdx: number }> = [];
  let missing = 0, weak = 0;
  const heights = dimensions(rowBands, params.uniformSize, layout?.y);
  const widths = dimensions(colBands, params.uniformSize, layout?.x);
  // Split rows only at shared cross-alleys between elongated blocks.
  // Isolated holes in a single row should not make extra segments.
  const splitRows = !!layout || (colBands.length >= 2 &&
    median(colBands.map(span)) >= 4 * median(rowBands.map(span)));
  rowBands.forEach((band, bandIdx) => {
    const row = heights[bandIdx];
    let columns = widths;
    if (params.mode === "rows" && !splitRows) {
      const line = new Float32Array(rw);
      for (let y = band.start; y <= band.end; y++) {
        for (let x = 0; x < rw; x++) line[x] += rotMask[y * rw + x];
      }
      const runs = findSegments(line, Math.max(1, row.size * 0.12), 3, gap);
      if (!runs.length) return;
      columns = dimensions([{ start: runs[0].start, end: runs[runs.length - 1].end }], false);
    }
    // A strip of weeds may cast a strong projection but lacks the same
    // alleys as the rest of the trial. Compare cover per pixel in this band.
    if (params.uniformSize && columns.length >= 3) {
      let plants = 0, alleys = 0, plantWidth = 0;
      const first = columns[0].start, last = columns[columns.length - 1].end;
      for (const col of columns) plantWidth += span(col);
      for (let y = band.start; y <= band.end; y++) {
        let c = 0;
        for (let x = first; x <= last; x++) {
          if (x > columns[c].end) c++;
          if (x < columns[c].start) alleys += rotMask[y * rw + x];
          else plants += rotMask[y * rw + x];
        }
      }
      const alleyWidth = last - first + 1 - plantWidth;
      // At the measured spacing, even shallow dips can mark a real alley.
      if (alleys / alleyWidth >= (layout ? 1 : 0.85) * plants / plantWidth) {
        if (layout) missing += columns.length;
        return;
      }
    }
    for (const col of columns) {
      let count = 0;
      for (let y = row.start; y <= row.end; y++) {
        for (let x = col.start; x <= col.end; x++) count += rotMask[y * rw + x];
      }
      const cover = count / (span(row) * span(col));
      if (cover < 0.025) { missing++; continue; }
      if (cover < 0.12) weak++;
      const x0 = col.mid - col.size / 2 + trim, x1 = col.mid + col.size / 2 - trim;
      const y0 = row.mid - row.size / 2 + trim, y1 = row.mid + row.size / 2 - trim;
      if (x1 > x0 && y1 > y0) rawRects.push({ x0, y0, x1, y1, bandIdx });
    }
  });

  let localRows = false;
  // Staggered blocks can cancel one another in the field-wide projection.
  // Use local evidence only when several long blocks agree on row spacing.
  if (params.mode === "rows" && !guided) {
    const profile = new Float32Array(rw);
    for (let i = 0; i < rotMask.length; i++) profile[i % rw] += rotMask[i];
    const blocks = bands(profile, 0.35, size, gap, params.uniformSize);
    const candidates = blocks.flatMap(col => {
      const local = new Float32Array(rh);
      for (let y = 0; y < rh; y++) {
        for (let x = col.start; x <= col.end; x++) local[y] += rotMask[y * rw + x];
      }
      const runs = repeatedRows(local, params.uniformSize);
      if (!runs) return [];
      const pitch = median(runs.slice(1).map((r,i) => midpoint(r) - midpoint(runs[i])));
      return span(col) >= 4 * pitch ? [{ col, runs, pitch }] : [];
    });
    if (candidates.length >= 3 && candidates.length >= blocks.length * 0.75) {
      const pitch = median(candidates.map(b => b.pitch));
      const consistent = candidates.filter(b => Math.abs(b.pitch - pitch) <= 0.2 * pitch);
      const segments = consistent.flatMap(({col, runs}) => runs.map(row => ({col, row})));
      if (consistent.length >= 3 && segments.length > rawRects.length * 1.5) {
        // Use a common footprint for uniform rows, constrained by actual
        // neighbor spacing. Exclude irregular peaks from the replacement.
        const thickness = pitch * 0.7;
        const length = dimensions(consistent.map(b => b.col), true)[0].size;
        const local = segments.sort((a,b) => midpoint(a.row) - midpoint(b.row));
        const replacement: typeof rawRects = [];
        const lastBottom = new Map<Segment, number>();
        let bandIdx = -1, start = -Infinity;
        for (const {row,col} of local) {
          const y = midpoint(row), x = midpoint(col);
          if (y - start > 0.5 * pitch) {
            start = y;
            bandIdx++;
          }
          const halfX = (params.uniformSize ? length : span(col)) / 2 - trim;
          const halfY = (params.uniformSize ? thickness : span(row)) / 2 - trim;
          if (halfX <= 0 || halfY <= 0 || 4 * halfX * halfY * dxM * dyM < params.minAreaM2) continue;
          // Column widths are disjoint and bands arrive top to bottom.
          if (y - halfY < (lastBottom.get(col) ?? -Infinity)) continue;
          lastBottom.set(col, y + halfY);
          replacement.push({ x0:x-halfX, x1:x+halfX, y0:y-halfY, y1:y+halfY, bandIdx });
        }
        if (replacement.length > rawRects.length) {
          rawRects.length = 0;
          for (const rect of replacement) rawRects.push(rect);
          localRows = true;
        }
      }
    }
  }

  const toNative = (rx: number, ry: number): Position => {
    const dx = rx + minRX - cx;
    const dy = ry + minRY - cy;
    const px = dx * cos - dy * sin + cx;
    const py = dx * sin + dy * cos + cy;
    return [grid.originX + px * grid.pixelSizeX, grid.originY - py * Math.abs(grid.pixelSizeY)];
  };

  const unsorted: DelineatedBox[] = [];
  rawRects.forEach((r, idx) => {
    const p1 = toNative(r.x0, r.y0);
    const p2 = toNative(r.x1, r.y0);
    const p3 = toNative(r.x1, r.y1);
    const p4 = toNative(r.x0, r.y1);
    const wNative = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const hNative = Math.hypot(p4[0] - p1[0], p4[1] - p1[1]);
    const areaM2 = Math.abs((r.x1 - r.x0) * (r.y1 - r.y0) * grid.pixelSizeX * grid.pixelSizeY);
    if (!layout && areaM2 < params.minAreaM2) return;
    const centerX = (p1[0] + p2[0] + p3[0] + p4[0]) / 4;
    const centerY = (p1[1] + p2[1] + p3[1] + p4[1]) / 4;
    unsorted.push({
      key: `b-${idx}`,
      fid: idx + 1,
      row: r.bandIdx + 1,
      col: 1,
      ringNative: [p1, p2, p3, p4, p1],
      centerNative: [centerX, centerY],
      areaM2,
      lengthM: Math.max(wNative, hNative),
      widthM: Math.min(wNative, hNative),
      extra: {},
    });
  });

  const boxes = assignFids(unsorted, order.startCorner, order.numbering);
  const greenFraction = mask.reduce((a, b) => a + b, 0) / Math.max(1, grid.valid.reduce((a, b) => a + b, 0));
  const sparse = suggested.canopyPct < 3 || greenFraction < 0.025 ||
    (weak > 0 && weak * 2 >= rawRects.length);
  const clipped = layout && params.uniformSize &&
    (heights.some(h => h.size < layout.y * 0.95) || widths.some(w => w.size < layout.x * 0.95));
  const uncertain = localRows || clipped || weak > 0 || missing > 0 || boxes.length < 2 || (params.mode === "plots" && (colBands.length < 2 || rowBands.length < 2));
  return {
    warning: sparse ? "sparse" : uncertain ? "uncertain" : null,
    angleDeg,
    mode: params.mode,
    crs,
    boxes,
    workingWidth: w,
    workingHeight: h,
    usedChm: Boolean(grid.chm && grid.chm.length === w * h),
    hasGeoreference: Boolean(crs.proj4),
    suggested,
    suggestRows: params.mode === "plots" && narrowRowsDominate(mask, w, h),
  };
}

/**
 * Re-assign 1-based FID, row, and col according to the user's chosen start corner
 * (tl, tr, bl, br) and numbering order (standard or serpentine).
 */
export function assignFids(
  input: DelineatedBox[],
  startCorner: StartCorner,
  numbering: NumberingOrder,
): DelineatedBox[] {
  if (!input.length) return [];

  const groups = new Map<number, DelineatedBox[]>();
  for (const box of input) {
    const bucket = groups.get(box.row) ?? [];
    bucket.push(box);
    groups.set(box.row, bucket);
  }

  const startTop = startCorner === "tl" || startCorner === "tr";
  const startLeft = startCorner === "tl" || startCorner === "bl";

  const vertical = Math.abs(input[0].ringNative[1][1] - input[0].ringNative[0][1]) >
       Math.abs(input[0].ringNative[1][0] - input[0].ringNative[0][0]);
  const rowEntries = [...groups.entries()].map(([rowId, items]) => {
    const meanY = items.reduce((s, b) => s + b.centerNative[1], 0) / items.length;
    return { rowId, meanY, x: items[0].centerNative[0], items };
  });
  rowEntries.sort((a, b) => vertical ? (startLeft ? a.x - b.x : b.x - a.x) : (startTop ? b.meanY - a.meanY : a.meanY - b.meanY));

  const out: DelineatedBox[] = [];
  let fid = 1;
  rowEntries.forEach((entry, rIdx) => {
    const rowItems = [...entry.items].sort((a, b) => vertical
      ? b.centerNative[1] - a.centerNative[1] : a.centerNative[0] - b.centerNative[0]);
    const forward = vertical ? startTop : startLeft;
    const reverseRow = forward === (numbering === "serpentine" && rIdx % 2 === 1);
    if (reverseRow) rowItems.reverse();
    rowItems.forEach((box, cIdx) => {
      out.push({
        ...box,
        fid: fid++,
        row: rIdx + 1,
        col: cIdx + 1,
      });
    });
  });
  return out;
}
