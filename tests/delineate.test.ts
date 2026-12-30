import { beforeAll, expect, it } from "vitest";
import { crsFromParts } from "@/lib/crs";
import { DEFAULT_PARAMS, assignFids, delineateGrid, type WorkingGrid } from "@/lib/delineate";
import { trial } from "./athalassa";

const crs = crsFromParts(32636, null, "m");
let grid: WorkingGrid;
beforeAll(async () => { grid = await trial(); });

it.each(["plots", "rows"] as const)("delineates Cyprus %s and preserves IDs through reordering", mode => {
  const { boxes } = delineateGrid(grid, { ...DEFAULT_PARAMS, mode }, crs);
  expect(boxes.length).toBeGreaterThan(1);
  for (const box of boxes) {
    expect(box.areaM2).toBeGreaterThan(0);
    expect(Math.abs(box.centerNative[0] - 536786)).toBeLessThan(15);
    expect(Math.abs(box.centerNative[1] - 3888288)).toBeLessThan(27);
  }
  const ordered = assignFids(boxes, "br", "serpentine");
  expect(ordered.map(b => b.fid)).toEqual(boxes.map((_, i) => i + 1));
  expect(ordered.map(b => b.centerNative).sort()).toEqual(boxes.map(b => b.centerNative).sort());
  const standard = assignFids(boxes, "br", "standard");
  const second = standard.filter(b => b.row === 2);
  expect(ordered.filter(b => b.row === 2).map(b => b.centerNative))
    .toEqual(second.reverse().map(b => b.centerNative));
});

it.each(["plots", "rows"] as const)("applies measured dimensions to %s", mode => {
  const params = { ...DEFAULT_PARAMS, mode, plotLengthM: 3.8, plotWidthM: 1.4 };
  const { boxes } = delineateGrid(grid, params, crs);
  expect(boxes.length).toBeGreaterThan(0);
  expect(boxes[0].areaM2).toBeCloseTo(params.plotLengthM * params.plotWidthM);
});
