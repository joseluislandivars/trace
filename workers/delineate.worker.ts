/// <reference lib="webworker" />

import { maskOutsideArea } from "@/lib/area-mask";
import type { Position } from "@/lib/geometry";
import { mosaicCrsError } from "@/lib/crs";
import proj4 from "proj4";
import { mapFromPixel, type Affine, type BBox } from "@/lib/affine";
import { delineateGrid, type DelineateParams, type NumberingOrder, type StartCorner } from "@/lib/delineate";
import { openRaster, previewRgb, readChmOnGrid } from "@/lib/raster";

export type DelineateWorkerRequest = {
  rgb: File;
  chm: File | null;
  params: DelineateParams;
  startCorner: StartCorner;
  numbering: NumberingOrder;
  /** Selected screen rectangle, in WGS84 around its perimeter. */
  areaCorners?: Position[] | null;
  maxWorkingSize?: number;
};

self.onmessage = async (event: MessageEvent<DelineateWorkerRequest>) => {
  const post = (msg: Record<string, unknown>) => self.postMessage(msg);
  try {
    const { rgb, chm, params, startCorner, numbering, areaCorners = null, maxWorkingSize = 1100 } = event.data;
    post({ type: "progress", pct: 8, template: "Opening the mosaic" });
    const mosaic = await openRaster(rgb, true);

    if (mosaic.samples < 3 || mosaicCrsError(mosaic.crs) || mosaic.transform.a <= 0 || mosaic.transform.e >= 0 || mosaic.transform.b || mosaic.transform.d) {
      throw new Error("Use a north-up RGB GeoTIFF with a projected coordinate system in metres.");
    }

    // Full native CRS bounding box from affine transform corners.
    const corners = [
      mapFromPixel(mosaic.transform, 0, 0),
      mapFromPixel(mosaic.transform, mosaic.width, 0),
      mapFromPixel(mosaic.transform, mosaic.width, mosaic.height),
      mapFromPixel(mosaic.transform, 0, mosaic.height),
    ];
    const fullBbox: BBox = [
      Math.min(...corners.map((c) => c[0])),
      Math.min(...corners.map((c) => c[1])),
      Math.max(...corners.map((c) => c[0])),
      Math.max(...corners.map((c) => c[1])),
    ];

    // If the user selected an area of interest (WGS84), intersect it with the mosaic extent.
    let bbox: BBox = fullBbox;
    let aoiPts: Position[] | null = null;
    if (areaCorners && mosaic.crs.proj4) {
      const toNative = proj4("WGS84", mosaic.crs.proj4);
      aoiPts = areaCorners.map(pt => toNative.forward(pt));
      const aoiMinX = Math.max(fullBbox[0], Math.min(...aoiPts.map((p) => p[0])));
      const aoiMinY = Math.max(fullBbox[1], Math.min(...aoiPts.map((p) => p[1])));
      const aoiMaxX = Math.min(fullBbox[2], Math.max(...aoiPts.map((p) => p[0])));
      const aoiMaxY = Math.min(fullBbox[3], Math.max(...aoiPts.map((p) => p[1])));
      if (aoiMaxX > aoiMinX && aoiMaxY > aoiMinY) {
        bbox = [aoiMinX, aoiMinY, aoiMaxX, aoiMaxY];
      } else throw new Error("Select an area inside the mosaic.");
    }

    post({ type: "progress", pct: 24, template: "Detecting canopy and orientation" });
    const preview = await previewRgb(mosaic, bbox, maxWorkingSize, undefined, (pct) => {
      post({ type: "progress", pct: Math.round(24 + pct * 0.28), template: "Detecting canopy and orientation" });
    });
    if (!preview) {
      throw new Error("Could not read pixels from the RGB orthomosaic.");
    }

    const outW = preview.width;
    const outH = preview.height;
    const n = outW * outH;
    const rgbPacked = new Uint8Array(n * 3);
    const valid = new Uint8Array(n);
    const rgba = preview.rgba;
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      rgbPacked[i * 3] = rgba[o];
      rgbPacked[i * 3 + 1] = rgba[o + 1];
      rgbPacked[i * 3 + 2] = rgba[o + 2];
      valid[i] = rgba[o + 3] > 0 ? 1 : 0;
    }

    // Account for rounding to the enclosing source pixel window.
    bbox = [preview.corners[0][0], preview.corners[2][1], preview.corners[2][0], preview.corners[0][1]];
    const pixelSizeX = (bbox[2] - bbox[0]) / outW;
    const pixelSizeY = (bbox[3] - bbox[1]) / outH;
    const destTransform: Affine = { a: pixelSizeX, b: 0, c: bbox[0], d: 0, e: -pixelSizeY, f: bbox[3] };

    if (aoiPts) {
      maskOutsideArea(valid, outW, destTransform, aoiPts);
      if (!valid.some(Boolean)) throw new Error("Select an area inside the mosaic.");
    }

    let chmData: Float32Array | null = null;
    if (chm) {
      post({ type: "progress", pct: 56, template: "Reading the canopy height model" });
      const chmRaster = await openRaster(chm, true);
      if (!chmRaster.crs.proj4 || chmRaster.samples !== 1) throw new Error("Use a georeferenced single-band CHM in metres.");
      const sameProj =
        Boolean(mosaic.crs.proj4 && chmRaster.crs.proj4) &&
        mosaic.crs.epsg != null &&
        mosaic.crs.epsg === chmRaster.crs.epsg;
      const project =
        !sameProj && mosaic.crs.proj4 && chmRaster.crs.proj4
          ? (() => {
              const conv = proj4(mosaic.crs.proj4, chmRaster.crs.proj4);
              return (x: number, y: number): [number, number] => {
                const [px, py] = conv.forward([x, y]);
                return [px, py];
              };
            })()
          : null;
      const chmRead = await readChmOnGrid(chmRaster, destTransform, outW, outH, project);
      if (!chmRead.some((h, i) => valid[i] && Number.isFinite(h) && h > -0.5 && h < 20)) throw new Error("No usable heights overlap this area. Check the CHM or remove it.");
      chmData = chmRead instanceof Float32Array ? chmRead : Float32Array.from(chmRead);
    }

    post({
      type: "progress",
      pct: 78,
      template: params.mode === "rows" ? "Separating rows" : "Separating plots",
    });
    const result = delineateGrid(
      {
        width: outW,
        height: outH,
        rgb: rgbPacked,
        valid,
        chm: chmData,
        originX: bbox[0],
        originY: bbox[3],
        pixelSizeX,
        pixelSizeY,
      },
      params,
      mosaic.crs,
      { startCorner, numbering },
    );

    post({ type: "progress", pct: 100, template: "Assigning FIDs" });
    post({ type: "result", result });
  } catch (error) {
    post({
      type: "error",
      message: error instanceof Error ? error.message : "The run failed.",
    });
  }
};
