/// <reference lib="webworker" />

import { fromBlob, type GeoTIFFImage } from "geotiff";
import { decodeJob, openTileDecoder, type DecodeContext, type TileDecoder } from "@/lib/decode-job";
import type { DecodeReply, DecodeRequest } from "@/lib/decode-pool";

let image: GeoTIFFImage;
let context: DecodeContext;
let decoder: TileDecoder | undefined;

self.onmessage = async ({ data }: MessageEvent<DecodeRequest>) => {
  try {
    if (data.init) {
      context = data.init;
      image = await (await fromBlob(context.file)).getImage(context.imageIndex);
      decoder = context.tiles ? await openTileDecoder(context.tiles) : undefined;
    }
    const values = await decodeJob(image, data.job, context, decoder);
    const reply: DecodeReply = { index: data.index, values };
    self.postMessage(reply, [values.buffer]);
  } catch {
    // The original worker retries this job and reports any real file error.
    self.postMessage(null);
  }
};
