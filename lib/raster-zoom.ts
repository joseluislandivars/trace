import type { Map } from "maplibre-gl";
import type { Position } from "@/lib/geometry";

/** One source pixel may fill this many screen pixels, matching the other Field Tools. */
export const MAX_RASTER_SCALE = 16;

export function pixelScale(screenWidthPx: number, sourceWidth: number) {
  if (!(screenWidthPx > 0) || !(sourceWidth > 0)) return 0;
  return screenWidthPx / sourceWidth;
}

export function zoomForPixelScale(currentZoom: number, currentScale: number, targetScale: number) {
  if (!(currentScale > 0) || !(targetScale > 0)) return currentZoom;
  return currentZoom + Math.log2(targetScale / currentScale);
}

export function rasterScreenWidth(map: Map, corners: [Position, Position, Position, Position]) {
  const nw = map.project(corners[0]);
  const ne = map.project(corners[1]);
  return Math.hypot(ne.x - nw.x, ne.y - nw.y);
}

export function rasterPixelScale(map: Map, corners: [Position, Position, Position, Position], sourceWidth: number) {
  return pixelScale(rasterScreenWidth(map, corners), sourceWidth);
}

export function rasterResampling(scale: number): "nearest" | "linear" {
  return scale > 1 ? "nearest" : "linear";
}
