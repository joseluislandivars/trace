import type { DecodeContext, DecodeJob } from "@/lib/decode-job";

export type DecodeRequest = { index: number; job: DecodeJob; init?: DecodeContext };
export type DecodeReply = { index: number; values: Float32Array } | null;

/** One active job per lane. Apply results in original order. Failed helpers are
 * retired and their jobs are retried by a healthy lane. */
export async function runDecodePool(
  jobs: DecodeJob[],
  lanes: number,
  context: DecodeContext,
  create: () => Worker,
  local: (job: DecodeJob) => Promise<Float32Array>,
  apply: (index: number, values: Float32Array) => void,
) {
  const helpers: Worker[] = [];
  const completed = new Map<number, Float32Array>();
  const pendingHelpers = new Set<() => void>();
  const retry: number[] = [];
  const waiting = new Set<() => void>();
  function wake() {
    for (const resume of waiting) resume();
    waiting.clear();
  }
  let next = 0, applied = 0, stopped = false;
  let failure: { error: unknown } | null = null;

  function request(worker: Worker, message: DecodeRequest): Promise<Float32Array | null> {
    return new Promise(resolve => {
      let done = false;
      const finish = (value: Float32Array | null) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        pendingHelpers.delete(cancel);
        worker.onmessage = null;
        worker.onmessageerror = null;
        worker.onerror = null;
        resolve(value);
      };
      const cancel = () => finish(null);
      const timer = setTimeout(cancel, 120_000);
      pendingHelpers.add(cancel);
      worker.onmessage = e => {
        const data = e.data as DecodeReply;
        finish(data && data.index === message.index && data.values instanceof Float32Array ? data.values : null);
      };
      worker.onmessageerror = cancel;
      worker.onerror = e => {
        e.preventDefault();
        finish(null);
      };
      try {
        worker.postMessage(message);
      } catch {
        finish(null);
      }
    });
  }

  function accept(index: number, values: Float32Array) {
    if (stopped) return;
    completed.set(index, values);
    while (completed.has(applied)) {
      const value = completed.get(applied)!;
      completed.delete(applied);
      apply(applied++, value);
    }
    wake();
  }

  async function run(worker?: Worker) {
    let init: DecodeContext | undefined = worker ? context : undefined;
    try {
      while (!stopped && (retry.length || next < jobs.length)) {
        // Bound out-of-order buffers if an earlier tile is slow. Always
        // let retries through so a failed tile can unblock the queue.
        if (!retry.length && next - applied >= 2 * (helpers.length + 1)) {
          await new Promise<void>(resolve => waiting.add(resolve));
          continue;
        }
        const pending = retry.pop();
        const index = pending ?? next++;
        const job = jobs[index];
        if (worker) {
          const result = await request(worker, { index, job, init });
          if (stopped) return;
          if (!result) {
            retry.push(index);
            wake();
            worker.terminate();
            return;
          }
          init = undefined;
          accept(index, result);
        } else {
          accept(index, await local(job));
        }
      }
    } catch (error) {
      if (!failure) failure = { error };
      stopped = true;
      wake();
      for (const helper of helpers) helper.terminate();
      for (const cancel of Array.from(pendingHelpers)) cancel();
    }
  }

  try {
    for (let i = 1; i < lanes; i++) {
      try {
        helpers.push(create());
      } catch {
        break; // Nested workers may be unavailable; continue on the original worker.
      }
    }
    console.info("Trace: " + (1 + helpers.length) + " decoding lane(s), " + jobs.length + " jobs");
    if (!helpers.length) return false;
    await Promise.all([run(), ...helpers.map(worker => run(worker))]);
    if (!failure && (retry.length || next < jobs.length)) await run();
    if (failure) throw (failure as { error: unknown }).error;
    return true;
  } finally {
    for (const helper of helpers) helper.terminate();
    completed.clear();
  }
}
