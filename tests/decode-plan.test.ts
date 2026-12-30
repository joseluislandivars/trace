import { afterEach, describe, expect, it, vi } from "vitest";
import { browserDecodePlan, decodePlan } from "@/lib/decode-plan";
import { runDecodePool, type DecodeRequest } from "@/lib/decode-pool";
import type { DecodeContext, DecodeJob } from "@/lib/decode-job";

const MIB = 1024 * 1024;
const context = { file: new Blob(), imageIndex: 0, samples: [0], xs: new Float64Array(), ys: new Float64Array() } as DecodeContext;
const jobs: DecodeJob[] = Array.from({ length: 12 }, (_, i) => ({
  kind: "window", box: { col: i, row: 0, width: 1, height: 1 },
}));

afterEach(() => vi.unstubAllGlobals());

describe("decoding resource policy", () => {
  it("keeps small images and limited machines on one lane", () => {
    expect(decodePlan(470 * 380, MIB, 10, 16, 8).lanes).toBe(1);
    expect(decodePlan(6000 * 6000, MIB, 10).lanes).toBe(1);
    expect(decodePlan(6000 * 6000, MIB, 10, 2, 8).lanes).toBe(1);
    expect(decodePlan(6000 * 6000, MIB, 10, 2, 4).lanes).toBe(1);
    expect(decodePlan(6000 * 6000, MIB, 10, 16, 4).lanes).toBe(1);
  });
  it("caps processors and reduces concurrency for unknown memory and large jobs", () => {
    expect(decodePlan(6000 * 6000, MIB, 10, 32, 8).lanes).toBe(4);
    expect(decodePlan(6000 * 6000, MIB, 10, 8, 8).lanes).toBe(4);
    expect(decodePlan(6000 * 6000, MIB, 10, 6, 8).lanes).toBe(3);
    expect(decodePlan(6000 * 6000, MIB, 10, 8).lanes).toBe(2);
    expect(decodePlan(6000 * 6000, 100 * MIB, 10, 8, 8).lanes).toBe(2);
    expect(decodePlan(6000 * 6000, 300 * MIB, 10, 8, 8).lanes).toBe(1);
    expect(decodePlan(6000 * 6000, MIB, 1, 8, 8).lanes).toBe(1);
  });
  it("reads browser hints and handles missing hints", () => {
    vi.stubGlobal("navigator", {});
    expect(browserDecodePlan(20_000_000, MIB, 10).lanes).toBe(1);
    vi.stubGlobal("navigator", { hardwareConcurrency: 8 });
    expect(browserDecodePlan(20_000_000, MIB, 10).lanes).toBe(2);
    vi.stubGlobal("navigator", { hardwareConcurrency: 8, deviceMemory: 16 });
    expect(browserDecodePlan(20_000_000, MIB, 10).lanes).toBe(4);
  });
});

class FakeWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  active = 0;
  terminated = false;
  initialized = 0;
  constructor(public mode: "ok" | "fail" | "crash", public processed: number[]) {}
  postMessage(message: DecodeRequest) {
    expect(this.active).toBe(0);
    this.active++;
    if (message.init) this.initialized++;
    setTimeout(() => {
      this.active--;
      if (this.terminated) return;
      this.processed.push(message.index);
      if (this.mode === "fail") this.onmessage?.({ data: null } as MessageEvent);
      else if (this.mode === "crash") this.onerror?.({ preventDefault() {} } as ErrorEvent);
      else this.onmessage?.({ data: { index: message.index, values: new Float32Array([message.index]) } } as MessageEvent);
    }, message.index % 3);
  }
  terminate() { this.terminated = true; }
}

async function run(modes: Array<"ok" | "fail" | "crash">, localError = false) {
  const processed: number[] = [];
  const helpers: FakeWorker[] = [];
  const applied: number[] = [];
  const local: number[] = [];
  let i = 0;
  const promise = runDecodePool(jobs, modes.length + 1, context,
    () => {
      const mode = modes[i++];
      if (!mode) throw new Error("unavailable");
      const w = new FakeWorker(mode, processed);
      helpers.push(w);
      return w as unknown as Worker;
    },
    async job => {
      if (localError) throw new Error("Incomplete TIFF tile");
      if (job.kind !== "window") throw new Error("unexpected");
      local.push(job.box.col);
      await new Promise(r => setTimeout(r, 2));
      return new Float32Array([job.box.col]);
    },
    (index, values) => {
      expect(values[0]).toBe(index);
      applied.push(index);
    });
  return { promise, helpers, applied, local };
}

describe("decoding worker pool", () => {
  it("applies indexed results in order and reuses and releases helpers", async () => {
    for (let repeat = 0; repeat < 2; repeat++) {
      const r = await run(["ok", "ok", "ok"]);
      expect(await r.promise).toBe(true);
      expect(r.applied).toEqual(jobs.map((_, i) => i));
      for (const h of r.helpers) {
        expect(h.initialized).toBe(1);
        expect(h.terminated).toBe(true);
      }
    }
  });
  it("retries failed and crashed helpers on healthy lanes", async () => {
    for (const modes of [["fail", "ok"], ["crash", "ok"], ["fail", "fail", "fail"]] as const) {
      const r = await run([...modes]);
      expect(await r.promise).toBe(true);
      expect(r.applied).toEqual(jobs.map((_, i) => i));
      expect(r.helpers.every(h => h.terminated)).toBe(true);
    }
  });
  it("falls back if nested workers cannot be created", async () => {
    const r = await run([]);
    expect(await r.promise).toBe(false);
    expect(r.applied).toEqual([]);
  });
  it("propagates real decoding errors and releases helpers", async () => {
    const r = await run(["fail", "ok"], true);
    await expect(r.promise).rejects.toThrow("Incomplete TIFF tile");
    expect(r.helpers.every(h => h.terminated)).toBe(true);
  });
});

it("limits buffered results behind a slow first read", async () => {
  const processed: number[] = [];
  const helper = new FakeWorker("ok", processed);
  const first = Promise.withResolvers<Float32Array>();
  const applied: number[] = [];
  vi.useFakeTimers();
  try {
    const result = runDecodePool(jobs, 2, context, () => helper as unknown as Worker,
      async job => {
        if (job.kind !== "window") throw new Error("unexpected");
        return job.box.col === 0 ? first.promise : new Float32Array([job.box.col]);
      }, i => applied.push(i));
    await vi.advanceTimersByTimeAsync(50);
    expect(processed).toEqual([1, 2, 3]);
    first.resolve(new Float32Array([0]));
    await vi.runAllTimersAsync();
    expect(await result).toBe(true);
    expect(applied).toEqual(jobs.map((_, i) => i));
  } finally {
    vi.useRealTimers();
  }
});
