import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createServer } from "vite";

import {
  CdpClient,
  createPageTarget,
  evaluateValue,
  launchChrome,
  reservePort,
  resolveChrome,
  resolveProfileDir,
  wait,
} from "../../../scripts/perf/cdp.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const unit = args[0];
const selector = args[1];
const times = (args[2] ?? "").split(",").filter(Boolean).map(Number);
if (!unit || !selector || times.length === 0) {
  console.error("usage: sample-animations.mjs <unit> <css selector of the animated elements> <ms,ms,...>");
  process.exit(2);
}

const SAMPLE = String.raw`((selector) => {
  const matrix = (value) => {
    if (!value || value === "none") return [1, 0, 0, 1, 0, 0];
    const numbers = value.slice(value.indexOf("(") + 1, -1).split(",").map(Number);
    return value.startsWith("matrix3d") ? [numbers[0], numbers[1], numbers[4], numbers[5], numbers[12], numbers[13]] : numbers;
  };
  return [...document.querySelectorAll(selector)].map((el) => {
    const style = getComputedStyle(el);
    const inner = el.querySelector("svg");
    const sway = inner ? matrix(getComputedStyle(inner).transform) : null;
    return {
      matrix: matrix(style.transform),
      opacity: parseFloat(style.opacity),
      sway: sway ? Math.round(Math.atan2(sway[1], sway[0]) * 180 / Math.PI * 1e4) / 1e4 : 0,
      box: { left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight },
      origin: style.transformOrigin,
    };
  });
})`;

const server = await createServer({ configFile: path.join(here, "react", "vite.config.mjs") });
await server.listen();
const base = server.resolvedUrls.local[0];
const port = await reservePort();
const profile = resolveProfileDir(undefined, "nsh-reference-samples");
const chrome = launchChrome({ chrome: resolveChrome(undefined), profileDir: profile.dir, port, headless: true });
profile.removeAfter(chrome);
let client;
try {
  const target = await createPageTarget(port);
  client = new CdpClient(target.webSocketDebuggerUrl);
  await client.connect();
  await client.send("Page.enable");
  await client.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  const loaded = client.once("Page.loadEventFired", 60_000);
  await client.send("Page.navigate", { url: `${base}?unit=${encodeURIComponent(unit)}&scheme=light` });
  await loaded;
  const deadline = Date.now() + 60_000;
  while (!(await evaluateValue(client, `typeof window.__seekAnimations === "function" && !!document.querySelector(${JSON.stringify(selector)})`))) {
    if (Date.now() > deadline) throw new Error(`the ${unit} fixture did not render`);
    await wait(100);
  }
  const samples = [];
  for (const ms of times) {
    await evaluateValue(client, `(window.__seekAnimations(${ms}), true)`);
    samples.push({ ms, particles: await evaluateValue(client, `${SAMPLE}(${JSON.stringify(selector)})`) });
  }
  const out = path.join(here, "..", "units", unit, "react.samples.json");
  writeFileSync(out, `${JSON.stringify({ source: "react", unit, selector, samples }, null, 1)}\n`);
  console.log(`${unit}: ${samples.length} moments, ${samples[0].particles.length} particles`);
} finally {
  client?.close();
  chrome.kill();
  await server.close();
}
