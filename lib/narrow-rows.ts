import { estimateOrientation } from "@/lib/delineate";

type Segment = { start: number; end: number };

const span = (s: Segment) => s.end - s.start + 1;
const midpoint = (s: Segment) => (s.start + s.end + 1) / 2;

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function smooth1D(src: Float32Array, radius: number): Float32Array {
  if (radius <= 0) return src;
  const out = new Float32Array(src.length);
  for (let i = 0; i < src.length; i++) {
    const a = Math.max(0, i - radius);
    const b = Math.min(src.length - 1, i + radius);
    let sum = 0;
    for (let j = a; j <= b; j++) sum += src[j];
    out[i] = sum / (b - a + 1);
  }
  return out;
}

function findRuns(profile: Float32Array, minVal: number, minLen: number, maxBridge: number): Segment[] {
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
    if (prev && seg.start - prev.end - 1 <= maxBridge) prev.end = seg.end;
    else merged.push({ ...seg });
  }
  return merged.filter((s) => span(s) >= minLen);
}

function rotateMask(mask: Uint8Array, w: number, h: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  const cx = w / 2;
  const cy = h / 2;
  const corners: [number, number][] = [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ].map(([x, y]) => {
    const dx = x - cx;
    const dy = y - cy;
    const cos = Math.cos(-rad);
    const sin = Math.sin(-rad);
    return [dx * cos - dy * sin + cx, dx * sin + dy * cos + cy];
  });
  const minRX = Math.floor(Math.min(...corners.map((c) => c[0])));
  const maxRX = Math.ceil(Math.max(...corners.map((c) => c[0])));
  const minRY = Math.floor(Math.min(...corners.map((c) => c[1])));
  const maxRY = Math.ceil(Math.max(...corners.map((c) => c[1])));
  const rw = Math.max(1, maxRX - minRX);
  const rh = Math.max(1, maxRY - minRY);
  const rot = new Uint8Array(rw * rh);
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  for (let ry = 0; ry < rh; ry++) {
    const dy = ry + 0.5 + minRY - cy;
    for (let rx = 0; rx < rw; rx++) {
      const dx = rx + 0.5 + minRX - cx;
      const sx = Math.floor(dx * cos - dy * sin + cx);
      const sy = Math.floor(dx * sin + dy * cos + cy);
      if (sx >= 0 && sx < w && sy >= 0 && sy < h) rot[ry * rw + rx] = mask[sy * w + sx];
    }
  }
  return { rot, rw, rh };
}

function profileAlongY(rot: Uint8Array, rw: number, rh: number) {
  const profile = new Float32Array(rh);
  for (let i = 0; i < rot.length; i++) if (rot[i]) profile[Math.floor(i / rw)]++;
  return profile;
}

function bandLooksLikeNarrowRows(rot: Uint8Array, rw: number, rh: number): boolean {
  const signal = smooth1D(profileAlongY(rot, rw, rh), 1);
  const peak = signal.reduce((a, b) => Math.max(a, b), 0);
  if (peak < 4) return false;

  for (const level of [0.26, 0.38, 0.5, 0.62]) {
    const bands = findRuns(signal, level * peak, 2, 1);
    if (bands.length < 8) continue;
    const gaps = bands.slice(1).map((band, i) => midpoint(band) - midpoint(bands[i]));
    const pitch = median(gaps);
    const thickness = median(bands.map(span));
    if (pitch < 4 || thickness > pitch * 0.88) continue;
    if (gaps.filter((gap) => Math.abs(gap - pitch) <= pitch * 0.2).length < gaps.length * 0.72) continue;

    const aspects: number[] = [];
    let covered = 0;
    let elongated = 0;
    for (const band of bands) {
      const line = new Float32Array(rw);
      for (let y = band.start; y <= band.end; y++) {
        for (let x = 0; x < rw; x++) line[x] += rot[y * rw + x];
      }
      const runs = findRuns(line, Math.max(1, span(band) * 0.18), 3, 2);
      for (const run of runs) {
        const aspect = span(run) / Math.max(1, span(band));
        aspects.push(aspect);
        covered++;
        if (aspect >= 5) elongated++;
      }
    }
    if (covered < 8) continue;
    // Plot grids split each band into shorter rectangles. Crop rows stay long
    // even when shared alleys divide a strip into several planted segments.
    if (median(aspects) >= 5 && elongated >= covered * 0.7) return true;
  }
  return false;
}

/** True when narrow, high-aspect parallel vegetation bands dominate the mask. */
export function narrowRowsDominate(mask: Uint8Array, width: number, height: number): boolean {
  let canopy = 0;
  for (let i = 0; i < mask.length; i++) canopy += mask[i];
  if (canopy < 40 || width < 8 || height < 8) return false;

  const angle = estimateOrientation(mask, width, height, true);
  const primary = rotateMask(mask, width, height, angle);
  if (bandLooksLikeNarrowRows(primary.rot, primary.rw, primary.rh)) return true;
  const swapped = rotateMask(mask, width, height, angle + 90);
  return bandLooksLikeNarrowRows(swapped.rot, swapped.rw, swapped.rh);
}
