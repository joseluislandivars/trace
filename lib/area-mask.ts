import { pixelFromMap, type Affine } from "@/lib/affine";
import type { Position } from "@/lib/geometry";

// A rotated screen rectangle covers only part of its enclosing raster window.
// Apply the four half-planes at pixel centres, preserving any existing nodata.
export function maskOutsideArea(valid: Uint8Array, width: number, grid: Affine, corners: Position[]) {
  const points = corners.map(([x, y]) => pixelFromMap(grid, x, y));
  const cx = points.reduce((sum, p) => sum + p[0], 0) / points.length;
  const cy = points.reduce((sum, p) => sum + p[1], 0) / points.length;
  points.forEach(([x, y], i) => {
    const next = points[(i + 1) % points.length];
    const dx = next[0] - x, dy = next[1] - y;
    const sign = Math.sign(dx * (cy - y) - dy * (cx - x));
    for (let row = 0; row * width < valid.length; row++) {
      const intercept = dx * (row + 0.5 - y) + dy * (x - 0.5);
      for (let col = 0; col < width; col++) {
        if ((intercept - dy * col) * sign < 0) valid[row * width + col] = 0;
      }
    }
  });
}
