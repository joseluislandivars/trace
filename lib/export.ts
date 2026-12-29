import JSZip from "jszip";
import proj4 from "proj4";
import { prjText, type Crs } from "@/lib/crs";
import { buildFieldBookTemplate } from "@/lib/csv";
import type { DelineatedBox } from "@/lib/delineate";
import type { Position } from "@/lib/geometry";

export type ExportCrs = "auto" | "epsg4326" | "utm";

function transformRing(ring: Position[], sourceCrs: Crs, target: Exclude<ExportCrs, "auto">): Position[] {
  if (target === "utm" || !sourceCrs.proj4) return ring;
  try {
    const converter = proj4(sourceCrs.proj4, "WGS84");
    return ring.map((pt) => {
      const [lon, lat] = converter.forward([pt[0], pt[1]]);
      return [lon, lat];
    });
  } catch {
    return ring;
  }
}

export function exportGeoJsonText(boxes: DelineatedBox[], sourceCrs: Crs, target: ExportCrs): string {
  const output = target === "auto" ? "epsg4326" : target;
  const isWgs84 = output === "epsg4326" && Boolean(sourceCrs.proj4);
  const collection = {
    type: "FeatureCollection",
    name: "trace_boundaries",
    crs: isWgs84
      ? { type: "name", properties: { name: "urn:ogc:def:crs:OGC:1.3:CRS84" } }
      : sourceCrs.epsg
        ? { type: "name", properties: { name: `urn:ogc:def:crs:EPSG::${sourceCrs.epsg}` } }
        : undefined,
    features: boxes.map((box) => ({
      type: "Feature",
      properties: {
        fid: box.fid,
        row: box.row,
        col: box.col,
        ...box.extra,
      },
      geometry: {
        type: "Polygon",
        coordinates: [[...transformRing(box.ringNative, sourceCrs, output)].reverse()],
      },
    })),
  };
  return JSON.stringify(collection, null, 2);
}

export function exportFieldBookCsvText(boxes: DelineatedBox[]): string {
  return buildFieldBookTemplate(boxes);
}

const WGS84_PRJ =
  'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433],AUTHORITY["EPSG","4326"]]';

export async function exportShapefileZip(
  boxes: DelineatedBox[],
  sourceCrs: Crs,
  target: ExportCrs,
): Promise<Blob> {
  // Parcel can reproject WGS84 GeoJSON but expects shapefiles in the raster CRS.
  const output = target === "auto" ? "utm" : target;
  const prj = output === "epsg4326" && sourceCrs.proj4 ? WGS84_PRJ : prjText(sourceCrs);
  const rings = boxes.map((b) => [transformRing(b.ringNative, sourceCrs, output)]);

  const shp = writeShp(rings, 5);
  const shx = writeShx(rings, 5);
  const dbf = writeDbf(boxes);

  const zip = new JSZip();
  zip.file("trace_boundaries.shp", shp);
  zip.file("trace_boundaries.shx", shx);
  zip.file("trace_boundaries.dbf", dbf);
  zip.file("trace_boundaries.prj", prj);
  zip.file("trace_boundaries.cpg", "UTF-8");
  return zip.generateAsync({ type: "blob" });
}

function boxOf(points: Position[]): [number, number, number, number] {
  if (!points.length) return [0, 0, 0, 0];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
}

function concat(arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((s, a) => s + a.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const a of arrays) {
    out.set(a, off);
    off += a.length;
  }
  return out;
}

function shapeHeader(points: Position[], shapeType: number, fileWords: number): Uint8Array {
  const header = new Uint8Array(100);
  const view = new DataView(header.buffer);
  view.setInt32(0, 9994, false);
  view.setInt32(24, fileWords, false);
  view.setInt32(28, 1000, true);
  view.setInt32(32, shapeType, true);
  const box = boxOf(points);
  view.setFloat64(36, box[0], true);
  view.setFloat64(44, box[1], true);
  view.setFloat64(52, box[2], true);
  view.setFloat64(60, box[3], true);
  return header;
}

function shapeRecord(parts: Position[][], number: number, shapeType: number): Uint8Array {
  const points = parts.flat();
  const box = boxOf(points);
  const content = 4 + 32 + 4 + 4 + parts.length * 4 + points.length * 16;
  const record = new Uint8Array(8 + content);
  const view = new DataView(record.buffer);
  view.setInt32(0, number, false);
  view.setInt32(4, content / 2, false);
  view.setInt32(8, shapeType, true);
  view.setFloat64(12, box[0], true);
  view.setFloat64(20, box[1], true);
  view.setFloat64(28, box[2], true);
  view.setFloat64(36, box[3], true);
  view.setInt32(44, parts.length, true);
  view.setInt32(48, points.length, true);
  let off = 52;
  let ptIdx = 0;
  for (const part of parts) {
    view.setInt32(off, ptIdx, true);
    off += 4;
    ptIdx += part.length;
  }
  for (const [x, y] of points) {
    view.setFloat64(off, x, true);
    view.setFloat64(off + 8, y, true);
    off += 16;
  }
  return record;
}

function writeShp(records: Position[][][], shapeType: number): Uint8Array {
  const bodies = records.map((parts, idx) => shapeRecord(parts, idx + 1, shapeType));
  let words = 50;
  for (const b of bodies) words += b.length / 2;
  return concat([shapeHeader(records.flat(2), shapeType, words), ...bodies]);
}

function writeShx(records: Position[][][], shapeType: number): Uint8Array {
  const header = shapeHeader(records.flat(2), shapeType, 50 + records.length * 4);
  const index = new Uint8Array(records.length * 8);
  const view = new DataView(index.buffer);
  let offset = 50;
  records.forEach((parts, i) => {
    const words = shapeRecord(parts, i + 1, shapeType).length / 2 - 4;
    view.setInt32(i * 8, offset, false);
    view.setInt32(i * 8 + 4, words, false);
    offset += words + 4;
  });
  return concat([header, index]);
}

function writeDbf(boxes: DelineatedBox[]): Uint8Array {
  const encoder = new TextEncoder();
  const extraSet = new Set<string>();
  for (const b of boxes) {
    for (const k of Object.keys(b.extra)) {
      if (k !== "fid" && k !== "row" && k !== "col") extraSet.add(k);
    }
  }
  const extraKeys = [...extraSet];

  type FieldDef = { name: string; sourceKey: string; type: "N" | "C"; width: number };
  const fields: FieldDef[] = [
    { name: "fid", sourceKey: "fid", type: "N", width: 10 },
    { name: "row", sourceKey: "row", type: "N", width: 10 },
    { name: "col", sourceKey: "col", type: "N", width: 10 },
  ];
  const usedNames = new Set(["fid", "row", "col"]);
  for (const k of extraKeys) {
    let short = k.replace(/[^\w]/g, "_").slice(0, 10) || "field";
    let n = 1;
    while (usedNames.has(short.toLowerCase())) {
      const suf = String(n++);
      short = short.slice(0, 10 - suf.length) + suf;
    }
    usedNames.add(short.toLowerCase());
    let maxLen = 16;
    for (const b of boxes) {
      const v = b.extra[k];
      if (v != null) maxLen = Math.max(maxLen, encoder.encode(String(v)).length);
    }
    fields.push({ name: short, sourceKey: k, type: "C", width: Math.min(254, maxLen) });
  }

  const recordLen = 1 + fields.reduce((s, f) => s + f.width, 0);
  const headerLen = 32 + fields.length * 32 + 1;
  const buf = new Uint8Array(headerLen + boxes.length * recordLen + 1);
  const view = new DataView(buf.buffer);
  const now = new Date();
  buf[0] = 3;
  buf[1] = now.getFullYear() - 1900;
  buf[2] = now.getMonth() + 1;
  buf[3] = now.getDate();
  view.setUint32(4, boxes.length, true);
  view.setUint16(8, headerLen, true);
  view.setUint16(10, recordLen, true);

  let off = 32;
  for (const f of fields) {
    const nb = encoder.encode(f.name.slice(0, 10));
    buf.set(nb, off);
    buf[off + 11] = f.type.charCodeAt(0);
    buf[off + 16] = f.width;
    buf[off + 17] = 0;
    off += 32;
  }
  buf[off] = 0x0d;

  let rOff = headerLen;
  for (const b of boxes) {
    buf[rOff++] = 0x20;
    for (const f of fields) {
      let raw = "";
      if (f.sourceKey === "fid") raw = String(b.fid);
      else if (f.sourceKey === "row") raw = String(b.row);
      else if (f.sourceKey === "col") raw = String(b.col);
      else raw = b.extra[f.sourceKey] == null ? "" : String(b.extra[f.sourceKey]);
      const encoded = new Uint8Array(f.width);
      const { written } = encoder.encodeInto(raw, encoded);
      buf.fill(0x20, rOff, rOff + f.width);
      if (f.type === "N") {
        buf.set(encoded.subarray(0, written), rOff + f.width - written);
      } else {
        buf.set(encoded.subarray(0, written), rOff);
      }
      rOff += f.width;
    }
  }
  buf[buf.length - 1] = 0x1a;
  return buf;
}
