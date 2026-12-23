/// <reference lib="webworker" />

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
  maxWorkingSize?: number;
};

self.onmessage = async (event: MessageEvent<DelineateWorkerRequest>) => {
  const post = (msg: Record<string, unknown>) => self.postMessage(msg);
  try {
    const { rgb, chm, params, startCorner, numbering, maxWorkingSize = 1100 } = event.data;
    post({ type: "progress", pct: 8, template: "Opening the mosaic" });
    const mosaic = await openRaster(rgb);

    // Compute native CRS bounding box from affine transform corners.
    const corners = [
      mapFromPixel(mosaic.transform, 0, 0),
      mapFromPixel(mosaic.transform, mosaic.width, 0),
      mapFromPixel(mosaic.transform, mosaic.width, mosaic.height),
      mapFromPixel(mosaic.transform, 0, mosaic.height),
    ];
    const bbox: BBox = [
      Math.min(...corners.map((c) => c[0])),
      Math.min(...corners.map((c) => c[1])),
      Math.max(...corners.map((c) => c[0])),
      Math.max(...corners.map((c) => c[1])),
    ];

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

    const pixelSizeX = (bbox[2] - bbox[0]) / outW;
    const pixelSizeY = (bbox[3] - bbox[1]) / outH;
    const destTransform: Affine = { a: pixelSizeX, b: 0, c: bbox[0], d: 0, e: -pixelSizeY, f: bbox[3] };

    let chmData: Float32Array | null = null;
    if (chm) {
      post({ type: "progress", pct: 56, template: "Reading the canopy height model" });
      const chmRaster = await openRaster(chm);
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
