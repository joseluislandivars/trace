import { describe, expect, it } from "vitest";
import { crsFromParts } from "@/lib/crs";
import { DEFAULT_PARAMS, buildCanopyMask, delineateGrid, type WorkingGrid } from "@/lib/delineate";
import { narrowRowsDominate } from "@/lib/narrow-rows";
import { trial } from "./athalassa";

const crs = crsFromParts(32636, null, "m");

function paintGrid(options: {
  width: number;
  height: number;
  rows: number;
  cols: number;
  rowThick: number;
  colThick: number;
  rowGap: number;
  colGap: number;
  angleDeg?: number;
}): WorkingGrid {
  const { width, height, rows, cols, rowThick, colThick, rowGap, colGap, angleDeg = 0 } = options;
  const rgb = new Uint8Array(width * height * 3);
  const valid = new Uint8Array(width * height).fill(1);
  for (let i = 0; i < width * height; i++) {
    rgb[i * 3] = 140;
    rgb[i * 3 + 1] = 110;
    rgb[i * 3 + 2] = 70;
  }
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const cx = width / 2;
  const cy = height / 2;
  const top = 24;
  const left = 24;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const rx = dx * cos + dy * sin + cx;
      const ry = -dx * sin + dy * cos + cy;
      const row = Math.floor((ry - top) / (rowThick + rowGap));
      const col = Math.floor((rx - left) / (colThick + colGap));
      if (row < 0 || col < 0 || row >= rows || col >= cols) continue;
      const localY = ry - top - row * (rowThick + rowGap);
      const localX = rx - left - col * (colThick + colGap);
      if (localY >= 0 && localY < rowThick && localX >= 0 && localX < colThick) {
        const i = y * width + x;
        rgb[i * 3] = 36;
        rgb[i * 3 + 1] = 148;
        rgb[i * 3 + 2] = 42;
      }
    }
  }
  return {
    width,
    height,
    rgb,
    valid,
    originX: 500000,
    originY: 4000000,
    pixelSizeX: 0.05,
    pixelSizeY: -0.05,
  };
}

describe("narrow row detector", () => {
  it("flags long parallel crop rows and ignores a plot grid", () => {
    const rows = paintGrid({
      width: 480, height: 560, rows: 22, cols: 1, rowThick: 6, colThick: 420, rowGap: 10, colGap: 0,
    });
    const splitRows = paintGrid({
      width: 480, height: 560, rows: 22, cols: 6, rowThick: 6, colThick: 62, rowGap: 10, colGap: 8,
    });
    const plots = paintGrid({
      width: 480, height: 560, rows: 8, cols: 10, rowThick: 28, colThick: 36, rowGap: 12, colGap: 10,
    });
    const rotated = paintGrid({
      width: 480, height: 560, rows: 22, cols: 1, rowThick: 6, colThick: 420, rowGap: 10, colGap: 0, angleDeg: 18,
    });

    expect(narrowRowsDominate(buildCanopyMask(rows, DEFAULT_PARAMS), rows.width, rows.height)).toBe(true);
    expect(narrowRowsDominate(buildCanopyMask(splitRows, DEFAULT_PARAMS), splitRows.width, splitRows.height)).toBe(true);
    expect(narrowRowsDominate(buildCanopyMask(rotated, DEFAULT_PARAMS), rotated.width, rotated.height)).toBe(true);
    expect(narrowRowsDominate(buildCanopyMask(plots, DEFAULT_PARAMS), plots.width, plots.height)).toBe(false);
    expect(narrowRowsDominate(new Uint8Array(rows.width * rows.height), rows.width, rows.height)).toBe(false);
  });

  it("suggests Rows after a Plots run without changing Cyprus boxes", async () => {
    const grid = await trial();
    const plots = delineateGrid(grid, { ...DEFAULT_PARAMS, mode: "plots" }, crs);
    const rows = delineateGrid(grid, { ...DEFAULT_PARAMS, mode: "rows" }, crs);
    expect(plots.boxes).toHaveLength(96);
    expect(rows.boxes).toHaveLength(12);
    expect(plots.suggestRows).toBe(false);
    expect(rows.suggestRows).toBe(false);

    const cropRows = paintGrid({
      width: 480, height: 560, rows: 22, cols: 1, rowThick: 6, colThick: 420, rowGap: 10, colGap: 0,
    });
    const suggested = delineateGrid(cropRows, { ...DEFAULT_PARAMS, mode: "plots" }, crs);
    const alreadyRows = delineateGrid(cropRows, { ...DEFAULT_PARAMS, mode: "rows" }, crs);
    expect(suggested.suggestRows).toBe(true);
    expect(alreadyRows.suggestRows).toBe(false);
    expect(alreadyRows.mode).toBe("rows");
  });
});
