import { spawn } from "node:child_process";
import { existsSync, unlinkSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { acquireFolderLock } from "../scripts/folder-lock.mjs";

const sockets: string[] = [];

function socketPath() {
  const path = join(tmpdir(), `trace-lock-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.sock`);
  sockets.push(path);
  return path;
}

function connectCode(path: string) {
  return new Promise<string | undefined>((resolve) => {
    const client = connect(path);
    client.once("connect", () => {
      client.end();
      resolve(undefined);
    });
    client.once("error", (error: NodeJS.ErrnoException) => resolve(error.code));
  });
}

async function leaveStaleSocket(path: string) {
  const child = spawn(process.execPath, ["-e", `
    const { createServer } = require("node:net");
    const server = createServer();
    server.listen(process.argv[1], () => process.stdout.write("ready"));
  `, path], { stdio: ["ignore", "pipe", "inherit"] });
  await new Promise<void>((resolve, reject) => {
    child.stdout?.on("data", (chunk) => {
      if (String(chunk).includes("ready")) resolve();
    });
    child.once("exit", (code) => reject(new Error("listener exited before ready: " + code)));
  });
  child.kill("SIGKILL");
  await new Promise((resolve) => child.once("exit", resolve));
}

afterEach(() => {
  for (const path of sockets.splice(0)) {
    try { unlinkSync(path); } catch { /* The lock close already removed it. */ }
  }
});

it("reclaims a real stale Unix socket left by a killed listener", async () => {
  const path = socketPath();
  await leaveStaleSocket(path);
  expect(existsSync(path)).toBe(true);
  expect(await connectCode(path)).toBe("ECONNREFUSED");

  const lock = await acquireFolderLock(path, false);
  expect(lock.listening).toBe(true);
  expect(await connectCode(path)).toBeUndefined();
  await new Promise<void>((resolve, reject) => lock.close((error) => error ? reject(error) : resolve()));
});

it("keeps the existing message when the folder lock is still held", async () => {
  const path = socketPath();
  const held = await acquireFolderLock(path, false);
  await expect(acquireFolderLock(path, false)).rejects.toThrow("This folder is already open. Check the other terminal window.");
  await new Promise<void>((resolve, reject) => held.close((error) => error ? reject(error) : resolve()));
});
