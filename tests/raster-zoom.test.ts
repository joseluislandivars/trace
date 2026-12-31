import { readFileSync } from "node:fs";
import { fromArrayBuffer } from "geotiff";
import { describe, expect, it } from "vitest";
import { MAX_RASTER_SCALE, pixelScale, rasterResampling, zoomForPixelScale } from "@/lib/raster-zoom";

describe("raster zoom limits", () => {
  it("uses the bundled Cyprus mosaic and stops at 16 screen pixels per source pixel", async () => {
    const bytes = readFileSync("public/sample/mosaic.tif");
    const tiff = await fromArrayBuffer(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    const image = await tiff.getImage();
    const width = image.getWidth();
    const height = image.getHeight();
    expect(width).toBe(1616);
    expect(height).toBe(2957);
    expect(MAX_RASTER_SCALE).toBe(16);

    const fittedScale = pixelScale(480, width);
    const oneToOne = zoomForPixelScale(18, fittedScale, 1);
    const closest = zoomForPixelScale(18, fittedScale, MAX_RASTER_SCALE);
    expect(closest).toBeGreaterThan(oneToOne);
    expect(closest - oneToOne).toBeCloseTo(4, 5);
    expect(rasterResampling(1)).toBe("linear");
    expect(rasterResampling(1.01)).toBe("nearest");
    expect(rasterResampling(MAX_RASTER_SCALE)).toBe("nearest");
  });
});
