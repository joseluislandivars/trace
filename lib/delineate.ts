import type { Crs } from "@/lib/crs";
import type { Position } from "@/lib/geometry";

export type LayoutMode = "plots" | "rows";
export type StartCorner = "tl" | "tr" | "bl" | "br";
export type NumberingOrder = "standard" | "serpentine";

export type DelineateParams = {
  mode: LayoutMode;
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
  sensitivity: 1.0,
  minHeightM: 0.08,
  minGapPx: 0,
  edgeTrimM: 0,
  minAreaM2: 0.5,
  angleOverrideDeg: null,
};

export type DelineatedBox = {
  /** Temporary stable key before/after delete & renumbering. */
  key: string;
  /** 1-based FID after ordering. */
  fid: number;
  /** 1-based row index after ordering. */
  row: number;
  /** 1-based column index after ordering (always 1..N per row; rows mode = 1). */
  col: number;
  /** Polygon ring in the mosaic's native projected CRS (5 positions, closed). */
  ringNative: Position[];
  /** Polygon center in native CRS for sorting/numbering. */
  centerNative: Position;
  /** Area in square metres (approximate native CRS units^2). */
  areaM2: number;
  /** Length and width in metres along the primary rotated axes. */
  lengthM: number;
  widthM: number;
  /** Attached field-book attributes matched on fid. */
  extra: Record<string, string | number | null>;
};

export type WorkingGrid = {
  width: number;
  height: number;
  /** RGB values packed as Uint8Array length width*height*3. */
  rgb: Uint8Array;
  /** Valid mask (1 = inside raster footprint, 0 = nodata/transparent). */
  valid: Uint8Array;
  /** Optional CHM heights in metres aligned to the exact same width*height grid. */
  chm?: Float32Array | null;
  /** Map coordinates of pixel (0, 0) top-left corner and pixel size in native CRS units. */
  originX: number;
  originY: number;
  pixelSizeX: number;
  pixelSizeY: number;
};

export type DelineationResult = {
  angleDeg: number;
  mode: LayoutMode;
  crs: Crs;
  boxes: DelineatedBox[];
  workingWidth: number;
  workingHeight: number;
  usedChm: boolean;
  /** True if the mosaic had a valid projected CRS in metres. */
  hasGeoreference: boolean;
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
  // Sensitivity > 1 raises threshold (stricter, more alley separation); < 1 captures sparser canopy.
  const thresh = Math.max(0.02, baseThresh * params.sensitivity);

  const mask = new Uint8Array(n);
  const chm = grid.chm;
  const hasChm = Boolean(chm && chm.length === n);
  for (let i = 0; i < n; i++) {
    if (!grid.valid[i]) continue;
    const greenOk = exg[i] >= thresh;
    if (hasChm && chm) {
      const h = chm[i];
      // Require either tall canopy or strong greenness; suppresses flat green alley weeds when CHM is valid.
      const heightOk = Number.isFinite(h) && h >= params.minHeightM;
      mask[i] = Number.isFinite(h) ? (greenOk && heightOk ? 1 : 0) : (greenOk ? 1 : 0);
    } else {
      mask[i] = greenOk ? 1 : 0;
    }
  }
  return morphOpenClose(mask, grid.width, grid.height, 1);
}

function morphOpenClose(src: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const eroded = morphPass(src, w, h, r, false);
  const opened = morphPass(eroded, w, h, r, true);
  const dilated = morphPass(opened, w, h, r, true);
  return morphPass(dilated, w, h, r, false);
}

function morphPass(src: Uint8Array, w: number, h: number, r: number, dilate: boolean): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h - 1, y + r);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w - 1, x + r);
      let hit = dilate ? 0 : 1;
      for (let yy = y0; yy <= y1; yy++) {
        const rowOff = yy * w;
        for (let xx = x0; xx <= x1; xx++) {
          const v = src[rowOff + xx];
          if (dilate ? v === 1 : v === 0) {
            hit = dilate ? 1 : 0;
            break;
          }
        }
        if (dilate ? hit === 1 : hit === 0) break;
      }
      out[y * w + x] = hit;
    }
  }
  return out;
}

/**
 * Estimate dominant crop row / plot orientation (degrees in [-45, 45]) directly in pixel space
 * by maximizing variance of the 1D horizontal projection profile.
 */
export function estimateOrientation(mask: Uint8Array, w: number, h: number): number {
  const cx = w / 2;
  const cy = h / 2;
  const stride = Math.max(1, Math.floor(Math.sqrt((w * h) / 60000)));
  const ptsX: number[] = [];
  const ptsY: number[] = [];
  for (let y = 0; y < h; y += stride) {
    const rowOff = y * w;
    for (let x = 0; x < w; x += stride) {
      if (mask[rowOff + x]) {
        ptsX.push(x - cx);
        ptsY.push(y - cy);
      }
    }
  }
  if (ptsX.length < 20) return 0;

  const diag = Math.ceil(Math.hypot(w, h));
  const half = Math.ceil(diag / 2);
  const scoreAngle = (deg: number) => {
    const rad = (deg * Math.PI) / 180;
    const sin = Math.sin(rad);
    const cos = Math.cos(rad);
    const bins = new Uint32Array(diag + 2);
    for (let i = 0; i < ptsX.length; i++) {
      const yr = ptsY[i] * cos - ptsX[i] * sin + half;
      const b = yr | 0;
      if (b >= 0 && b < bins.length) bins[b]++;
    }
    let sum = 0;
    let sumSq = 0;
    let count = 0;
    for (let b = 0; b < bins.length; b++) {
      const v = bins[b];
      if (v === 0 && count === 0) continue;
      sum += v;
      sumSq += v * v;
      count++;
    }
    if (count === 0) return 0;
    const mean = sum / count;
    return sumSq / count - mean * mean;
  };

  let bestDeg = 0;
  let bestScore = -1;
  // Coarse sweep: −45° to +45° in 1° steps
  for (let d = -45; d <= 45; d += 1) {
    const s = scoreAngle(d);
    if (s > bestScore) {
      bestScore = s;
      bestDeg = d;
    }
  }
  // Fine sweep: ±1.5° in 0.25° steps
  const start = Math.max(-45, bestDeg - 1.5);
  const end = Math.min(45, bestDeg + 1.5);
  for (let d = start; d <= end; d += 0.25) {
    const s = scoreAngle(d);
    if (s > bestScore) {
      bestScore = s;
      bestDeg = d;
    }
  }
  return Math.round(bestDeg * 100) / 100;
}

type Segment = { start: number; end: number };

/** Extract contiguous active runs from a 1D projection profile with gap bridging. */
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

  // Merge segments separated by gaps smaller than maxBridge (noise specks).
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

/** Smooth a 1D array with a symmetric box filter. */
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

function rotatePoint(x: number, y: number, cx: number, cy: number, rad: number): [number, number] {
  const dx = x - cx;
  const dy = y - cy;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return [dx * cos - dy * sin + cx, dx * sin + dy * cos + cy];
}

/**
 * Core delineation algorithm on a pre-prepared WorkingGrid.
 * Works identically for Plots (spaced on both axes, irregular alleys preserved)
 * and Rows (non-overlapping parallel row strips with spacing between them).
 */
export function delineateGrid(
  grid: WorkingGrid,
  params: DelineateParams,
  crs: Crs,
  order: { startCorner: StartCorner; numbering: NumberingOrder } = { startCorner: "tl", numbering: "standard" },
): DelineationResult {
  const { width: w, height: h } = grid;
  const mask = buildCanopyMask(grid, params);
  const angleDeg = params.angleOverrideDeg != null && Number.isFinite(params.angleOverrideDeg)
    ? params.angleOverrideDeg
    : estimateOrientation(mask, w, h);

  const rad = (angleDeg * Math.PI) / 180;
  const cx = w / 2;
  const cy = h / 2;

  // Compute rotated canvas bounds so nothing gets clipped.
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

  // Sample mask into rotated frame (nearest neighbor).
  const rotMask = new Uint8Array(rw * rh);
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  for (let ry = 0; ry < rh; ry++) {
    const dy = ry + minRY - cy;
    const rowOff = ry * rw;
    for (let rx = 0; rx < rw; rx++) {
      const dx = rx + minRX - cx;
      const sx = Math.round(dx * cos - dy * sin + cx);
      const sy = Math.round(dx * sin + dy * cos + cy);
      if (sx >= 0 && sx < w && sy >= 0 && sy < h) {
        rotMask[rowOff + rx] = mask[sy * w + sx];
      }
    }
  }

  // Row projection (Y axis).
  const yProfRaw = new Float32Array(rh);
  let maxY = 0;
  for (let ry = 0; ry < rh; ry++) {
    const rowOff = ry * rw;
    let sum = 0;
    for (let rx = 0; rx < rw; rx++) sum += rotMask[rowOff + rx];
    yProfRaw[ry] = sum;
    if (sum > maxY) maxY = sum;
  }

  const yProf = smooth1D(yProfRaw, 1);
  const yMinThreshold = Math.max(2, maxY * 0.12);
  const minRowThickness = Math.max(3, Math.round(Math.min(w, h) * 0.008));
  const minGapY = params.minGapPx > 0 ? params.minGapPx : Math.max(2, Math.round(Math.min(w, h) * 0.005));
  const rowBands = findSegments(yProf, yMinThreshold, minRowThickness, minGapY);

  const avgPxM = (Math.abs(grid.pixelSizeX) + Math.abs(grid.pixelSizeY)) / 2 || 1;
  const trimPx = Math.max(0, params.edgeTrimM / avgPxM);

  const rawRects: Array<{ x0: number; y0: number; x1: number; y1: number; bandIdx: number }> = [];

  if (params.mode === "rows") {
    // Rows mode: one non-overlapping horizontal strip per row band, clipped to active canopy extent.
    rowBands.forEach((band, bIdx) => {
      let xMin = rw;
      let xMax = -1;
      for (let ry = band.start; ry <= band.end; ry++) {
        const rowOff = ry * rw;
        for (let rx = 0; rx < rw; rx++) {
          if (rotMask[rowOff + rx]) {
            if (rx < xMin) xMin = rx;
            if (rx > xMax) xMax = rx;
          }
        }
      }
      if (xMax <= xMin) return;
      const x0 = xMin + trimPx;
      const x1 = xMax + 1 - trimPx;
      const y0 = band.start + trimPx;
      const y1 = band.end + 1 - trimPx;
      if (x1 <= x0 || y1 <= y0) return;
      rawRects.push({ x0, y0, x1, y1, bandIdx: bIdx });
    });
  } else {
    // Plots mode: inside each row band, detect individual plots separated by alleys (irregular gaps preserved).
    rowBands.forEach((band, bIdx) => {
      const xProfRaw = new Float32Array(rw);
      let maxX = 0;
      for (let rx = 0; rx < rw; rx++) {
        let sum = 0;
        for (let ry = band.start; ry <= band.end; ry++) {
          sum += rotMask[ry * rw + rx];
        }
        xProfRaw[rx] = sum;
        if (sum > maxX) maxX = sum;
      }
      const xProf = smooth1D(xProfRaw, 1);
      const xMinThreshold = Math.max(1, maxX * 0.14);
      const minPlotWidth = Math.max(4, Math.round(Math.min(w, h) * 0.01));
      const minGapX = params.minGapPx > 0 ? params.minGapPx : Math.max(2, Math.round(Math.min(w, h) * 0.005));
      const colSegs = findSegments(xProf, xMinThreshold, minPlotWidth, minGapX);

      for (const seg of colSegs) {
        const x0 = seg.start + trimPx;
        const x1 = seg.end + 1 - trimPx;
        const y0 = band.start + trimPx;
        const y1 = band.end + 1 - trimPx;
        if (x1 <= x0 || y1 <= y0) continue;
        rawRects.push({ x0, y0, x1, y1, bandIdx: bIdx });
      }
    });
  }

  // Convert rotated pixel rectangles back to mosaic native CRS polygons.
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
    const wNative = (r.x1 - r.x0) * Math.abs(grid.pixelSizeX);
    const hNative = (r.y1 - r.y0) * Math.abs(grid.pixelSizeY);
    const areaM2 = wNative * hNative;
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
  return {
    angleDeg,
    mode: params.mode,
    crs,
    boxes,
    workingWidth: w,
    workingHeight: h,
    usedChm: Boolean(grid.chm && grid.chm.length === w * h),
    hasGeoreference: Boolean(crs.proj4),
  };
}

/**
 * Re-assign 1-based FID, row, and col according to the user's chosen start corner
 * (tl, tr, bl, br) and numbering order (standard or serpentine).
 * Works safely even after plots/rows are manually deleted.
 */
export function assignFids(
  input: DelineatedBox[],
  startCorner: StartCorner,
  numbering: NumberingOrder,
): DelineatedBox[] {
  if (!input.length) return [];

  // Group boxes by their existing row band index so irregular rows stay grouped cleanly.
  const groups = new Map<number, DelineatedBox[]>();
  for (const box of input) {
    const bucket = groups.get(box.row) ?? [];
    bucket.push(box);
    groups.set(box.row, bucket);
  }

  // Sort rows from north→south (descending Y) or south→north (ascending Y).
  const startTop = startCorner === "tl" || startCorner === "tr";
  const startLeft = startCorner === "tl" || startCorner === "bl";

  const rowEntries = [...groups.entries()].map(([rowId, items]) => {
    const meanY = items.reduce((s, b) => s + b.centerNative[1], 0) / items.length;
    return { rowId, meanY, items };
  });
  rowEntries.sort((a, b) => (startTop ? b.meanY - a.meanY : a.meanY - b.meanY));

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
