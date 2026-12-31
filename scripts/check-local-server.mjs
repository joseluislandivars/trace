import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chromium } from "playwright";

function startLauncher() {
  const child = spawn(process.execPath, ["scripts/local.mjs", "--no-open"], {
    cwd: process.cwd(),
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  const ready = new Promise((resolve, reject) => {
    const onData = (chunk) => {
      output += chunk;
      const match = output.match(/Ready at (http:\/\/127\.0\.0\.1:\d+)/);
      if (match) resolve(match[1]);
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.once("exit", (code) => reject(new Error("launcher exited before ready: " + code + "\n" + output)));
  });
  return { child, ready };
}

async function stopLauncher(child) {
  if (child.exitCode !== null || child.signalCode) return;
  child.kill("SIGTERM");
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve();
    }, 4000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
let launcher = startLauncher();
try {
  const url = await launcher.ready;
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(15000);
  await page.goto(url);
  await page.getByText("Running locally").waitFor();
  assert.equal(await page.getByRole("alert").filter({ hasText: "Trace stopped running" }).count(), 0);

  await page.locator('input[type="file"]').nth(0).setInputFiles("public/sample/mosaic.tif");
  await page.getByRole("button", { name: "Select area", exact: true }).waitFor();
  await page.getByRole("button", { name: "Delineate", exact: true }).click();
  await page.locator("polygon[role=button]").first().waitFor();
  const plots = await page.locator("polygon[role=button]").count();
  assert.ok(plots > 0);

  await stopLauncher(launcher.child);
  await page.getByRole("alert").getByText("Trace stopped running").waitFor({ timeout: 12000 });
  await page.getByRole("button", { name: "Reload page", exact: true }).waitFor();
  await page.getByText("Stopped", { exact: true }).first().waitFor({ timeout: 12000 });
  assert.equal(await page.locator("polygon[role=button]").count(), plots);
  assert.equal(await page.getByRole("button", { name: "Stopped", exact: true }).isDisabled(), true);
  await page.screenshot({ path: "/opt/cursor/artifacts/trace_local_server_stopped_banner.png" });

  const port = new URL(url).port;
  const restarted = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", port], {
    cwd: process.cwd(),
    stdio: ["ignore", "pipe", "pipe"],
  });
  launcher = { child: restarted, ready: Promise.resolve(url) };
  await page.waitForFunction(async (health) => {
    try {
      const response = await fetch(health, { cache: "no-store" });
      return response.ok;
    } catch {
      return false;
    }
  }, url + "/api/local-health", { timeout: 20000 });
  await page.getByRole("alert").filter({ hasText: "Trace stopped running" }).waitFor({ state: "hidden", timeout: 12000 });
  await page.getByText("Running locally").waitFor();
  assert.equal(await page.locator("polygon[role=button]").count(), plots);
  console.log("Local server stop and restart checks passed.");
} finally {
  await stopLauncher(launcher.child);
  await browser.close();
}
