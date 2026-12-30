import { describe, expect, it } from "vitest";
import { maskOutsideArea } from "@/lib/area-mask";
import { crsFromParts } from "@/lib/crs";
import { parseFieldBook } from "@/lib/csv";
import { DEFAULT_PARAMS, delineateGrid, type WorkingGrid } from "@/lib/delineate";
import { exportFieldBookCsvText, exportGeoJsonText, exportShapefileZip } from "@/lib/export";
import JSZip from "jszip";

const crs = crsFromParts(32614, null, "m");
const soil = [143, 115, 83], leaf = [45, 146, 33];
function field(isPlant: (x: number, y: number) => boolean, degrees = 0): WorkingGrid {
  const width = 400, height = 400;
  const rgb = new Uint8Array(width * height * 3);
  const a = degrees * Math.PI / 180;
  for (let i = 0; i < width * height; i++) {
    const x = i % width - 200, y = Math.floor(i / width) - 200;
    const green = isPlant(x * Math.cos(a) + y * Math.sin(a), y * Math.cos(a) - x * Math.sin(a));
    rgb.set(green ? leaf : soil, 3 * i);
  }
  return { width, height, rgb, valid: new Uint8Array(width * height).fill(1),
    originX: 500000, originY: 3400000, pixelSizeX: 0.05, pixelSizeY: 0.05 };
}
const planted = (x: number, y: number) => Math.abs(x) < 132 && Math.abs(y) < 126 &&
  Math.abs(x - Math.round(x / 55) * 55) < 20 && Math.abs(y - Math.round(y / 90) * 90) < 34;

describe("trial delineation", () => {
  it.each([-12.7, 24, -35])("recovers separated plots rotated by %s degrees", angle => {
    const result = delineateGrid(field(planted, angle), DEFAULT_PARAMS, crs);
    expect(result.angleDeg).toBeCloseTo(angle, 0);
    expect(result.boxes).toHaveLength(15);
    expect(result.warning).toBeNull();
    expect(result.boxes[0].widthM).toBeLessThan(2.5);
  });
  it("omits an empty location and flags the incomplete grid", () => {
    const g = field((x, y) => planted(x, y) && (Math.abs(x) > 22 || Math.abs(y) > 36));
    const result = delineateGrid(g, DEFAULT_PARAMS, crs);
    expect(result.boxes).toHaveLength(14);
    expect(result.warning).toBe("uncertain");
  });
  it("flags isolated seedlings without inventing a trial", () => {
    const g = field((x,y) => x % 16 === 0 && y % 16 === 0);
    expect(delineateGrid(g, DEFAULT_PARAMS, crs)).toMatchObject({ warning: "sparse", boxes: [] });
  });
  it("preserves visible short plants with a low or partially missing CHM", () => {
    const g = field(planted);
    g.chm = Float32Array.from(g.valid, (_, i) => i % 3 ? 0.04 : NaN);
    const result = delineateGrid(g, DEFAULT_PARAMS, crs);
    expect(result.suggested?.minHeightM).toBe(0);
    expect(result.boxes).toHaveLength(15);
  });
  it("orders vertical rows from the chosen side", () => {
    const g = field((x,y) => Math.abs(y) < 170 && Math.abs(x) < 125 && Math.abs(x - Math.round(x / 55) * 55) < 9);
    const result = delineateGrid(g, { ...DEFAULT_PARAMS, mode: "rows" }, crs, {startCorner:"tr",numbering:"standard"});
    expect(result.boxes).toHaveLength(5);
    expect(result.boxes[0].centerNative[0]).toBeGreaterThan(result.boxes[4].centerNative[0]);
  });
  it("masks the corners of a rotated selection while respecting nodata", () => {
    const valid = new Uint8Array(25).fill(1);
    valid[12] = 0;
    maskOutsideArea(valid, 5, {a:1,b:0,c:0,d:0,e:-1,f:5}, [[0,2.5],[2.5,5],[5,2.5],[2.5,0]]);
    expect(valid[0]).toBe(0);
    expect(valid[24]).toBe(0);
    expect(valid[12]).toBe(0);
    expect(valid[11]).toBe(1);
    expect(valid[13]).toBe(1);
  });
});

describe("field book and exports", () => {
  it.each(["name\na", "fid\n1a", "fid\n1\n01", "fid\n-3", "fid,name\n2,\"unclosed"])("rejects ambiguous joins", csv => {
    expect(() => parseFieldBook(csv)).toThrow();
  });
  it("keeps the generated row and col, including when a template is reimported", () => {
    expect(parseFieldBook('fid,row,col,name\n1,7,9,"Á, B"').byFid.get(1)).toEqual({fid:"1", name:"Á, B"});
  });
  it("exports WGS84, native coordinates, joined UTF-8 values and indexed shapes", async () => {
    const { boxes } = delineateGrid(field(planted), DEFAULT_PARAMS, crs);
    boxes[0].extra = {name: "Málaga, 1"};
    expect(parseFieldBook(exportFieldBookCsvText(boxes)).byFid.get(1)?.name).toBe("Málaga, 1");
    const native = JSON.parse(exportGeoJsonText(boxes, crs, "utm"));
    expect(native.features[0].geometry.coordinates[0][0]).toEqual(boxes[0].ringNative[0]);
    const geo = JSON.parse(exportGeoJsonText(boxes, crs, "epsg4326"));
    expect(JSON.parse(exportGeoJsonText(boxes, crs, "auto"))).toEqual(geo);
    expect(geo.features[0].geometry.coordinates[0][0][0]).toBeCloseTo(-99, 2);
    const zip = await JSZip.loadAsync(await (await exportShapefileZip(boxes, crs, "auto")).arrayBuffer());
    expect(await zip.file("trace_boundaries.prj")!.async("text")).toContain('AUTHORITY["EPSG","32614"]');
    expect(Object.keys(zip.files)).toHaveLength(5);
    expect(await zip.file("trace_boundaries.dbf")!.async("text")).toContain("Málaga, 1");
    expect((await zip.file("trace_boundaries.shx")!.async("uint8array")).length).toBe(100 + 8 * boxes.length);
  });
});

describe("measured plot dimensions", () => {
  const settings = { ...DEFAULT_PARAMS, plotLengthM: 1.5, plotWidthM: 0.25 };
  // Only a one-pixel gap between short sides. The automatic minimum
  // area would also reject these plots.
  const narrow = (x: number, y: number) =>
    Math.abs(x) <= 180 && Math.abs(y) <= 92 &&
    Math.abs(x - Math.round(x / 40) * 40) < 15 &&
    Math.abs(y - Math.round(y / 6) * 6) < 3;
  it.each([false, true])("separates thin plots in either orientation (vertical %s)", vertical => {
    const grid = field((x, y) => vertical ? narrow(y, x) : narrow(x, y));
    const { boxes } = delineateGrid(grid, settings, crs);
    expect(boxes).toHaveLength(9 * 31);
    expect(boxes[0].widthM).toBeCloseTo(0.25);
    expect(boxes[0].lengthM).toBeCloseTo(1.5);
    expect(boxes[0].areaM2).toBeCloseTo(0.375);
  });
  it("keeps empty and uninterrupted ground free of invented divisions", () => {
    for (const plant of [() => false, (x: number, y: number) => Math.abs(x) < 150 && Math.abs(y) < 120]) {
      expect(delineateGrid(field(plant), settings, crs).boxes).toHaveLength(0);
    }
  });
  it("respects trim on a rotated trial and omits an empty plot", () => {
    const grid = field((x, y) => planted(x, y) && (Math.abs(x) > 22 || Math.abs(y) > 36), -12.7);
    const result = delineateGrid(grid, { ...settings, plotLengthM: 3.4, plotWidthM: 2, edgeTrimM: 0.1 }, crs);
    expect(result.boxes).toHaveLength(14);
    expect(result.boxes[0].areaM2).toBeCloseTo(1.8 * 3.2);
    expect(result.warning).toBe("uncertain");
  });
});

describe("segmented crop rows", () => {
  // Three long blocks, 30 closely spaced rows, one missing segment
  // and a short break in one planted strip that is not a shared alley.
  const strips = (x: number, y: number) => Math.abs(y + 5) < 150 &&
    Math.abs(y - Math.round(y / 10) * 10) <= 3 &&
    Math.abs(x) <= 170 && Math.abs(x - Math.round(x / 120) * 120) < 52 &&
    !(Math.abs(y) <= 3 && Math.abs(x) < 60) &&
    !(Math.abs(y - 20) <= 3 && Math.abs(x - 120) < 10);
  const rows = { ...DEFAULT_PARAMS, mode: "rows" as const };
  it.each([0, -0.8, 90])("splits shared alleys at %s degrees without bridging missing segments", angle => {
    const result = delineateGrid(field(strips, angle), rows, crs);
    expect(result.boxes).toHaveLength(89);
    expect(result.warning).toBe("uncertain");
    expect(result.boxes.every(b => b.lengthM > 4.5 && b.lengthM < 5.5)).toBe(true);
    if (angle === 90) {
      expect(result.boxes[0].centerNative[1]).toBeGreaterThan(result.boxes[1].centerNative[1]);
      expect(result.boxes[0].centerNative[0]).toBeLessThan(result.boxes[3].centerNative[0]);
    }
  });
  it("applies measured row segment length and width", () => {
    const result = delineateGrid(field(strips, -0.8), { ...rows, plotLengthM: 5, plotWidthM: 0.35 }, crs);
    expect(result.boxes).toHaveLength(89);
    expect(result.boxes[0].areaM2).toBeCloseTo(1.75);
  });
});

it("finds short horizontal rows even when the field is taller than wide", () => {
  const grid = field((x, y) => Math.abs(y) < 180 && Math.abs(y - Math.round(y / 10) * 10) < 3 &&
    Math.abs(x) < 85 && Math.abs(x - Math.round(x / 60) * 60) < 25);
  const result = delineateGrid(grid, { ...DEFAULT_PARAMS, mode: "rows", autoTune: false, minAreaM2: 0.3 }, crs);
  expect(Math.abs(result.angleDeg)).toBeLessThan(2);
  expect(result.boxes.length).toBeGreaterThan(90);
});

it("recovers staggered strips in blocks with complementary row gaps", () => {
  const grid = field((x, y) => {
    const block = Math.floor((x + 160) / 80);
    if (block < 0 || block >= 4 || Math.abs(x + 120 - block * 80) >= 34) return false;
    const offset = y - (block % 2) * 6;
    return Math.abs(offset) < 162 && Math.abs(offset - Math.round(offset / 12) * 12) <= 3;
  });
  const result = delineateGrid(grid, { ...DEFAULT_PARAMS, mode: "rows", autoTune: false, minAreaM2: 0.3 }, crs);
  expect(Math.abs(result.angleDeg)).toBeLessThan(1);
  expect(result.boxes).toHaveLength(108);
  const aligned = delineateGrid(grid, { ...DEFAULT_PARAMS, mode: "rows", autoTune: false,
    minAreaM2: 0.3, angleOverrideDeg: 0 }, crs);
  expect(aligned.boxes).toHaveLength(108);
  expect(aligned.warning).toBe("uncertain");
});
