import { expect, it } from "vitest";
import { crsFromParts } from "@/lib/crs";
import { DEFAULT_PARAMS, buildCanopyMask, delineateGrid } from "@/lib/delineate";
import { narrowRowsDominate } from "@/lib/narrow-rows";
import { trial } from "./athalassa";

const crs = crsFromParts(32636, null, "m");

it("does not treat the Cyprus plot trial as narrow crop rows", async () => {
  const grid = await trial();
  const mask = buildCanopyMask(grid, DEFAULT_PARAMS);
  expect(narrowRowsDominate(mask, grid.width, grid.height)).toBe(false);

  const plots = delineateGrid(grid, { ...DEFAULT_PARAMS, mode: "plots" }, crs);
  const rows = delineateGrid(grid, { ...DEFAULT_PARAMS, mode: "rows" }, crs);
  expect(plots.boxes).toHaveLength(96);
  expect(rows.boxes).toHaveLength(12);
  expect(plots.suggestRows).toBe(false);
  expect(rows.suggestRows).toBe(false);
});
