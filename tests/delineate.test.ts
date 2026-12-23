import { describe, expect, it } from "vitest";
import { crsFromParts } from "@/lib/crs";
import { parseFieldBook } from "@/lib/csv";
import { DEFAULT_PARAMS, assignFids, delineateGrid, type WorkingGrid } from "@/lib/delineate";

function makeSyntheticPlotsGrid(): WorkingGrid {
  // 2 rows x 3 cols of green plots on bare soil with IRREGULAR alley gaps!
  const width = 180;
  const height = 100;
  const rgb = new Uint8Array(width * height * 3);
  const valid = new Uint8Array(width * height).fill(1);

  // Fill with brown soil
  for (let i = 0; i < width * height; i++) {
    rgb[i * 3] = 140;
    rgb[i * 3 + 1] = 110;
    rgb[i * 3 + 2] = 80;
  }
  const paintPlot = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * width + x) * 3;
        rgb[i] = 45;
        rgb[i + 1] = 165;
        rgb[i + 2] = 40;
      }
    }
  };
  // Row 1 (y: 12..34) — irregular X gaps (8px vs 22px)
  paintPlot(10, 12, 48, 34);
  paintPlot(56, 12, 94, 34);
  paintPlot(116, 12, 154, 34);
  // Row 2 (y: 62..84) — wide alley between rows (28px)
  paintPlot(10, 62, 48, 84);
  paintPlot(56, 62, 94, 84);
  paintPlot(116, 62, 154, 84);

  return {
    width,
    height,
    rgb,
    valid,
    originX: 641740,
    originY: 3073552,
    pixelSizeX: 0.1,
    pixelSizeY: 0.1,
  };
}

const utm14 = crsFromParts(32614, null, "m");

describe("delineateGrid", () => {
  it("detects spaced plots with irregular alleys (2x3 = 6 plots)", () => {
    const grid = makeSyntheticPlotsGrid();
    const res = delineateGrid(grid, { ...DEFAULT_PARAMS, mode: "plots", minAreaM2: 0.5 }, utm14, {
      startCorner: "tl",
      numbering: "standard",
    });
    expect(res.boxes.length).toBe(6);
    expect(res.boxes.map((b) => b.fid)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("detects non-overlapping spaced rows (2 rows)", () => {
    const grid = makeSyntheticPlotsGrid();
    const res = delineateGrid(grid, { ...DEFAULT_PARAMS, mode: "rows", minAreaM2: 0.5 }, utm14, {
      startCorner: "tl",
      numbering: "standard",
    });
    expect(res.boxes.length).toBe(2);
    // Rows must not overlap vertically
    const ys0 = res.boxes[0].ringNative.map((p) => p[1]);
    const ys1 = res.boxes[1].ringNative.map((p) => p[1]);
    expect(Math.min(...ys0)).toBeGreaterThan(Math.max(...ys1));
  });

  it("supports serpentine ordering and bottom-right start corner", () => {
    const grid = makeSyntheticPlotsGrid();
    const res = delineateGrid(grid, { ...DEFAULT_PARAMS, mode: "plots", minAreaM2: 0.5 }, utm14, {
      startCorner: "tl",
      numbering: "serpentine",
    });
    const row2 = res.boxes.filter((b) => b.row === 2);
    expect(row2.map((b) => b.fid)).toEqual([4, 5, 6]);
    // Serpentine row 2 runs right-to-left: FID 4 centerX > FID 6 centerX
    expect(row2[0].centerNative[0]).toBeGreaterThan(row2[2].centerNative[0]);

    const br = assignFids(res.boxes, "br", "standard");
    expect(br[0].fid).toBe(1);
    expect(br[0].centerNative[1]).toBeLessThan(br[br.length - 1].centerNative[1]);
    expect(br[0].centerNative[0]).toBeGreaterThan(br[2].centerNative[0]);
  });

  it("parses field-book CSV matching strictly on fid while keeping extra columns", () => {
    const fb = parseFieldBook("fid,name,genotype,treatment\n1,Alfabar,ALF-01,Check\n2,Bulldog 805,BD-805,High-yield\n");
    expect(fb.rowCount).toBe(2);
    expect(fb.byFid.get(1)?.name).toBe("Alfabar");
    expect(fb.byFid.get(2)?.genotype).toBe("BD-805");
  });
});
