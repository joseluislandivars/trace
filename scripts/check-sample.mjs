import assert from "node:assert/strict";
import { chromium } from "playwright";

const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.route("https://**/*", route => route.abort());
  await page.goto(process.env.TRACE_URL ?? "http://127.0.0.1:4722");
  const button = name => page.getByRole("button", { name, exact: true });
  const choose = (i, file) => page.locator('input[type="file"]').nth(i).setInputFiles("public/sample/" + file);
  const count = n => page.waitForFunction(n => document.querySelectorAll("polygon[role=button]").length === n, n);
  await button("Map style").click();
  await page.getByText("None", { exact: true }).click();
  await choose(0, "mosaic.tif");
  await choose(1, "height.tif");
  await choose(2, "fieldbook_sample.csv");
  await button("Delineate").click();
  await count(12);
  await page.getByText(/6 matched CSV rows/).waitFor();
  await page.locator(".field select").nth(1).selectOption("serpentine");
  const [download] = await Promise.all([page.waitForEvent("download"), button("GeoJSON").click()]);
  const stream = await download.createReadStream();
  const parts = [];
  for await (const part of stream) parts.push(part);
  const { features } = JSON.parse(Buffer.concat(parts).toString());
  assert.equal(features.length, 12);
  assert.equal(features[0].properties.name, "Alfabar");
  assert.ok(features[4].geometry.coordinates[0][0][0] > features[5].geometry.coordinates[0][0][0]);
  await page.locator("polygon[role=button]").first().click();
  await button("Delete selected").click();
  await count(11);
  await button("Rows").click();
  await count(0);
  await button("Delineate").click();
  await count(3);
  await button("es").click();
  await page.getByText("Surcos", { exact: true }).waitFor();
  await button("pt").click();
  await page.getByText("Linhas", { exact: true }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.locator(".results-sheet").evaluate(s => s.scrollWidth - s.clientWidth), 0);
  assert.deepEqual(errors, []);
  console.log("Sample passed with 12 plots and 3 rows.");
} finally {
  await browser.close();
}
