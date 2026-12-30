import { fromFile } from "geotiff";
import type { WorkingGrid } from "@/lib/delineate";

export async function trial(): Promise<WorkingGrid> {
  const file = await fromFile("public/sample/mosaic.tif");
  try {
    const image = await file.getImage();
    const [originX, originY] = image.getOrigin();
    const [dx, dy] = image.getResolution();
    const width = 601, height = 1100;
    const rgb = await image.readRasters({ width, height, interleave: true });
    return { width, height, originX, originY, rgb: Uint8Array.from(rgb),
      valid: new Uint8Array(width * height).fill(1),
      pixelSizeX: dx * image.getWidth() / width, pixelSizeY: -dy * image.getHeight() / height };
  } finally { await file.close(); }
}
