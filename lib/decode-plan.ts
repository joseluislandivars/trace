const MIB = 1024 * 1024;

export type DecodePlan = { lanes: number; budget: number };

/** Bound CPU lanes and temporary decoding buffers. The original worker is one lane. */
export function decodePlan(pixels: number, jobBytes: number, jobs: number,
  cores?: number, memory?: number): DecodePlan {
  const knownMemory = typeof memory === "number" && Number.isFinite(memory) && memory > 0;
  if (typeof cores !== "number" || !Number.isFinite(cores) || cores < 4 ||
      (knownMemory && memory! <= 4) || pixels < 2_000_000 || jobs < 2) {
    return { lanes: 1, budget: 0 };
  }
  const limit = Math.min(Math.floor(cores / 2), knownMemory ? 4 : 2);
  const budget = (knownMemory ? 256 : 128) * MIB;
  const memoryLanes = jobBytes > 0 && Number.isFinite(jobBytes) ? Math.floor(budget / jobBytes) : 1;
  return { lanes: Math.max(1, Math.min(limit, jobs, memoryLanes)), budget };
}

export function browserDecodePlan(pixels: number, jobBytes: number, jobs: number): DecodePlan {
  const nav = typeof navigator === "undefined" ? undefined :
    navigator as Navigator & { deviceMemory?: number };
  return decodePlan(pixels, jobBytes, jobs, nav?.hardwareConcurrency, nav?.deviceMemory);
}
