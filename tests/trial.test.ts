import { describe, expect, it } from "vitest";
import { maskOutsideArea } from "@/lib/area-mask";
import { crsFromParts } from "@/lib/crs";
import { parseFieldBook } from "@/lib/csv";
import { DEFAULT_PARAMS, delineateGrid } from "@/lib/delineate";
import { exportFieldBookCsvText, exportGeoJsonText, exportShapefileZip } from "@/lib/export";
import JSZip from "jszip";

import { trial } from "./athalassa";

const crs = crsFromParts(32636, null, "m");
describe("trial selection", () => {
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
    const { boxes } = delineateGrid(await trial(), DEFAULT_PARAMS, crs);
    boxes[0].extra = {name: "Málaga, 1"};
    expect(parseFieldBook(exportFieldBookCsvText(boxes)).byFid.get(1)?.name).toBe("Málaga, 1");
    const native = JSON.parse(exportGeoJsonText(boxes, crs, "utm"));
    expect(native.features[0].geometry.coordinates[0][0]).toEqual(boxes[0].ringNative[0]);
    const geo = JSON.parse(exportGeoJsonText(boxes, crs, "epsg4326"));
    expect(JSON.parse(exportGeoJsonText(boxes, crs, "auto"))).toEqual(geo);
    expect(geo.features[0].geometry.coordinates[0][0][0]).toBeCloseTo(33.404, 2);
    const zip = await JSZip.loadAsync(await (await exportShapefileZip(boxes, crs, "auto")).arrayBuffer());
    expect(await zip.file("trace_boundaries.prj")!.async("text")).toContain('AUTHORITY["EPSG","32636"]');
    expect(Object.keys(zip.files)).toHaveLength(5);
    expect(await zip.file("trace_boundaries.dbf")!.async("text")).toContain("Málaga, 1");
    expect((await zip.file("trace_boundaries.shx")!.async("uint8array")).length).toBe(100 + 8 * boxes.length);
  });
});
