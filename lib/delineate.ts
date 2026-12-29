import { isGreen } from "@/lib/canopeo";
import type { Crs } from "@/lib/crs";
import type { Position } from "@/lib/geometry";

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
 * (like January alfalfa) and tall closed canopies.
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
  const px = new Uint32Array(2 * half), py = new Uint32Array(2 * half);
  function energy(p: Uint32Array) {
    let sum = 0;
    for (let i = 1; i < p.length - 1; i++) sum += (p[i-1] + p[i] + p[i+1]) ** 2;
    return sum;
  }
  let best = -1, angle = 0;
  function score(deg: number) {
    const rad = deg * Math.PI / 180;
    const c = Math.cos(rad), s = Math.sin(rad);
    px.fill(0);
    py.fill(0);
    for (let i = 0; i < xs.length; i++) {
      px[Math.floor(xs[i] * c + ys[i] * s + half)]++;
      py[Math.floor(ys[i] * c - xs[i] * s + half)]++;
    }
    const x = energy(px), y = energy(py);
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
function dimensions(runs: Segment[], uniform: boolean) {
  let common = median(runs.map(span));
  for (let i = 1; i < runs.length; i++) common = Math.min(common, midpoint(runs[i]) - midpoint(runs[i - 1]) - 0.5);
  return runs.map(s => ({ ...s, mid: midpoint(s), size: uniform ? common : span(s) }));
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
  const rowBands = bands(yProfile, dense ? 0.4 : 0.145, size, gap, params.uniformSize);
  const xProfile = new Float32Array(rw);
  for (const band of rowBands) {
    for (let y = band.start; y <= band.end; y++) {
      for (let x = 0; x < rw; x++) xProfile[x] += rotMask[y * rw + x];
    }
  }
  const colBands = bands(xProfile, dense ? 0.51 : 0.26, size, gap, params.uniformSize);
  const avgPxM = (Math.abs(grid.pixelSizeX) + Math.abs(grid.pixelSizeY)) / 2;
  const trim = Math.max(0, params.edgeTrimM / avgPxM);
  const rawRects: Array<{ x0: number; y0: number; x1: number; y1: number; bandIdx: number }> = [];
  let missing = 0, weak = 0;
  const heights = dimensions(rowBands, params.uniformSize);
  const widths = dimensions(colBands, params.uniformSize);
  rowBands.forEach((band, bandIdx) => {
    const row = heights[bandIdx];
    let columns = widths;
    if (params.mode === "rows") {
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
    if (params.mode === "plots" && params.uniformSize && columns.length >= 3) {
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
      if (alleys / alleyWidth >= 0.85 * plants / plantWidth) return;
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
    if (areaM2 < params.minAreaM2) return;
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
  const uncertain = weak > 0 || missing > 0 || boxes.length < 2 || (params.mode === "plots" && colBands.length < 2);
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

  const vertical = input.every(b => groups.get(b.row)?.length === 1)
    && Math.abs(input[0].ringNative[1][1] - input[0].ringNative[0][1]) >
       Math.abs(input[0].ringNative[1][0] - input[0].ringNative[0][0]);
  const rowEntries = [...groups.entries()].map(([rowId, items]) => {
    const meanY = items.reduce((s, b) => s + b.centerNative[1], 0) / items.length;
    return { rowId, meanY, x: items[0].centerNative[0], items };
  });
  rowEntries.sort((a, b) => vertical ? (startLeft ? a.x - b.x : b.x - a.x) : (startTop ? b.meanY - a.meanY : a.meanY - b.meanY));

  const out: DelineatedBox[] = [];
  let fid = 1;
  rowEntries.forEach((entry, rIdx) => {
    const rowItems = [...entry.items].sort((a, b) => a.centerNative[0] - b.centerNative[0]);
    const reverseRow = numbering === "serpentine" ? (startLeft ? rIdx % 2 === 1 : rIdx % 2 === 0) : !startLeft;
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
