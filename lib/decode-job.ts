import { getDecoder, type GeoTIFFImage } from "geotiff";

export type Window = { col: number; row: number; width: number; height: number };
export type Tile = { offset: number; length: number; id: number };
export type DecodeJob =
  | { kind: "tiles"; tiles: Tile[]; offset: number; length: number; endOfBatch: boolean }
  | { kind: "window"; box: Window; publish?: boolean };
export type DecoderParameters = {
  tileWidth: number; tileHeight: number; predictor: number; bitsPerSample: number;
  planarConfiguration: number; samplesPerPixel: number; JPEGTables?: unknown;
};
export type TileDecoding = { compression: number; parameters: DecoderParameters };
export type DecodeContext = {
  file: Blob;
  imageIndex: number;
  samples: number[];
  xs: Float64Array;
  ys: Float64Array;
  tiles?: TileDecoding;
};

export function lowerBound(axis: Float64Array, value: number) {
  let low = 0, high = axis.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (axis[mid] < value) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function sampledBounds(box: Window, xs: Float64Array, ys: Float64Array) {
  const left = lowerBound(xs, box.col), right = lowerBound(xs, box.col + box.width);
  const top = lowerBound(ys, box.row), bottom = lowerBound(ys, box.row + box.height);
  return { left, right: Math.max(left, right), top, bottom: Math.max(top, bottom) };
}

export async function openTileDecoder(decoding: TileDecoding) {
  return getDecoder(decoding.compression, decoding.parameters as Parameters<typeof getDecoder>[1]);
}
export type TileDecoder = Awaited<ReturnType<typeof openTileDecoder>>;

export async function decodeTile(decoder: TileDecoder, bytes: Uint8Array, batchOffset: number,
  tile: Tile, required: number): Promise<Uint8Array | null> {
  const start = tile.offset - batchOffset;
  const compressed = bytes.subarray(start, start + tile.length);
  const pixels = !tile.length ? null : new Uint8Array(await decoder.decode(compressed.slice().buffer));
  if (pixels && pixels.length < required) throw new Error("Incomplete TIFF tile");
  return pixels;
}

export async function fetchRange(image: GeoTIFFImage, offset: number, length: number) {
  return length ? new Uint8Array((await image.source.fetch([{ offset, length }]))[0]) : new Uint8Array();
}

export async function readWindow(image: GeoTIFFImage, box: Window, samples: number[]) {
  return image.readRasters({
    window: [box.col, box.row, box.col + box.width, box.row + box.height],
    width: box.width, height: box.height, samples, interleave: false,
  });
}

export function tileBox(image: GeoTIFFImage, id: number): Window {
  const tw = image.getTileWidth(), th = image.getTileHeight();
  const cols = Math.ceil(image.getWidth() / tw);
  return { col: id % cols * tw, row: Math.floor(id / cols) * th, width: tw, height: th };
}

export function jobBoxes(image: GeoTIFFImage, job: DecodeJob): Window[] {
  return job.kind === "window" ? [job.box] : job.tiles.map(t => tileBox(image, t.id));
}

/** Decode a job and retain only globally sampled pixels, using the original sample grid. */
export async function decodeJob(image: GeoTIFFImage, job: DecodeJob,
  context: Pick<DecodeContext, "samples" | "xs" | "ys" | "tiles">, decoder?: TileDecoder): Promise<Float32Array> {
  const { samples, xs, ys } = context;
  const boxes = jobBoxes(image, job);
  const bounds = boxes.map(box => sampledBounds(box, xs, ys));
  const count = bounds.reduce((sum, b) => sum + (b.right - b.left) * (b.bottom - b.top), 0);
  const out = new Float32Array(count * samples.length);
  let p = 0;
  const bytes = job.kind === "tiles" ? await fetchRange(image, job.offset, job.length) : null;
  for (let k = 0; k < boxes.length; k++) {
    const box = boxes[k], b = bounds[k];
    let read: (pixel: number, band: number) => number;
    if (job.kind === "tiles") {
      const parameters = context.tiles!.parameters;
      const stride = parameters.samplesPerPixel;
      const pixels = await decodeTile(decoder!, bytes!, job.offset, job.tiles[k], box.width * box.height * stride);
      read = (i, band) => pixels ? pixels[i * stride + samples[band]] : NaN;
    } else {
      const raw = await readWindow(image, box, samples);
      read = (i, band) => raw[band][i] as number;
    }
    for (let y = b.top; y < b.bottom; y++) {
      const row = (ys[y] - box.row) * box.width;
      for (let x = b.left; x < b.right; x++) {
        const pixel = row + xs[x] - box.col;
        for (let band = 0; band < samples.length; band++) out[p++] = read(pixel, band);
      }
    }
  }
  return out;
}
