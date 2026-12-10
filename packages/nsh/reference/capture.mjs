import { mkdirSync, writeFileSync } from "node:fs";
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
const unit = args.find((arg) => !arg.startsWith("--"));
const option = (name) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : undefined;
};
if (!unit) {
  console.error("usage: capture.mjs <unit> [--out <dir>] [--chrome <path>]");
  process.exit(2);
}
const out = path.resolve(option("out") ?? path.join(here, "..", "units", unit));
const VIEWPORT = { width: 1280, height: 800, deviceScaleFactor: 2 };

const HELPERS = String.raw`(() => {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const rgba = (css) => {
    if (!css || css === "transparent") return [0, 0, 0, 0];
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = "#000";
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const hex = ([r, g, b, a]) => "#" + [r, g, b, Math.round(a * 255)].map((v) => v.toString(16).padStart(2, "0")).join("");
  const over = (top, under) => {
    const a = top[3] + under[3] * (1 - top[3]);
    if (a === 0) return [0, 0, 0, 0];
    const mix = (i) => Math.round((top[i] * top[3] + under[i] * under[3] * (1 - top[3])) / a);
    return [mix(0), mix(1), mix(2), a];
  };
  const firstStop = (image) => {
    const match = /^linear-gradient\((.*)\)$/.exec(image.trim());
    if (!match) return null;
    const parts = [];
    let depth = 0, start = 0;
    for (let i = 0; i < match[1].length; i++) {
      const c = match[1][i];
      if (c === "(") depth++;
      else if (c === ")") depth--;
      else if (c === "," && depth === 0) { parts.push(match[1].slice(start, i)); start = i + 1; }
    }
    parts.push(match[1].slice(start));
    const stop = parts.find((p) => !/^\s*(to |-?[\d.]+(deg|turn|rad))/.test(p));
    return stop ? stop.trim().replace(/\s+-?[\d.]+(%|px)$/, "") : null;
  };
  const colors = (el) => {
    const s = getComputedStyle(el);
    let bg = rgba(s.backgroundColor);
    const stop = s.backgroundImage !== "none" ? firstStop(s.backgroundImage) : null;
    if (stop) bg = over(rgba(stop), bg);
    return {
      background: bg[3] === 0 ? null : hex(bg),
      color: hex(rgba(s.color)),
      border: parseFloat(s.borderTopWidth) > 0 ? { width: parseFloat(s.borderTopWidth), color: hex(rgba(s.borderTopColor)) } : null,
      opacity: parseFloat(s.opacity),
    };
  };
  const textLeaf = (el) => [...el.children].every((child) => getComputedStyle(child).display === "inline" && textLeaf(child));
  const dump = () => {
  const root = document.getElementById("fixture");
  const origin = root.getBoundingClientRect();
  const box = (r) => ({ x: r.left - origin.left, y: r.top - origin.top, width: r.width, height: r.height });
  const nodes = [...root.querySelectorAll("[data-testid]")].map((el) => {
    const s = getComputedStyle(el);
    const range = document.createRange();
    range.selectNodeContents(el);
    const text = textLeaf(el) ? el.innerText : "";
    let effectiveOpacity = 1;
    for (let at = el; at; at = at === root ? null : at.parentElement) effectiveOpacity *= parseFloat(getComputedStyle(at).opacity);
    return {
      testID: el.dataset.testid,
      effectiveOpacity,
      kind: "view",
      bounds: box(el.getBoundingClientRect()),
      ...colors(el),
      radius: parseFloat(s.borderTopLeftRadius),
      padding: { left: parseFloat(s.paddingLeft), right: parseFloat(s.paddingRight) },
      text: text || null,
      textBounds: text ? box(range.getBoundingClientRect()) : null,
      font: { size: parseFloat(s.fontSize), weight: Number(s.fontWeight), lineHeight: parseFloat(s.lineHeight) || null, family: s.fontFamily },
      shadow: s.boxShadow === "none" ? null : s.boxShadow,
    };
  });
  const page = colors(root);
  return { root: { width: origin.width, height: origin.height, background: page.background, color: page.color }, nodes };
  };
  window.__reference = { colors, dump };
  return true;
})()`;

const server = await createServer({ configFile: path.join(here, "react", "vite.config.mjs") });
await server.listen();
const base = server.resolvedUrls.local[0];
const port = await reservePort();
const profile = resolveProfileDir(undefined, "nsh-reference");
const chrome = launchChrome({ chrome: resolveChrome(option("chrome")), profileDir: profile.dir, port, headless: true });
profile.removeAfter(chrome);
let client;
try {
  const target = await createPageTarget(port);
  client = new CdpClient(target.webSocketDebuggerUrl);
  await client.connect();
  await client.send("Page.enable");
  await client.send("DOM.enable");
  await client.send("CSS.enable");
  await client.send("Emulation.setDeviceMetricsOverride", { ...VIEWPORT, mobile: false });
  mkdirSync(out, { recursive: true });

  for (const scheme of ["light", "dark"]) {
    const loaded = client.once("Page.loadEventFired", 60_000);
    await client.send("Page.navigate", { url: `${base}?unit=${encodeURIComponent(unit)}&scheme=${scheme}` });
    await loaded;
    const deadline = Date.now() + 60_000;
    while (!(await evaluateValue(client, `!!document.querySelector("#fixture [data-testid]")`))) {
      if (Date.now() > deadline) throw new Error(`the ${unit} fixture did not render`);
      await wait(100);
    }
    await evaluateValue(client, "document.fonts.ready.then(() => true)");
    await wait(300);

    await evaluateValue(client, HELPERS);
    const dump = await evaluateValue(client, "window.__reference.dump()");
    const { root } = await client.send("DOM.getDocument", { depth: 0 });
    for (const node of dump.nodes) {
      const { nodeId } = await client.send("DOM.querySelector", { nodeId: root.nodeId, selector: `[data-testid="${node.testID}"]` });
      node.states = {};
      for (const pseudo of ["hover", "active"]) {
        await client.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: pseudo === "active" ? ["hover", "active"] : ["hover"] });
        node.states[pseudo] = await evaluateValue(
          client,
          `window.__reference.colors(document.querySelector('[data-testid=${JSON.stringify(node.testID)}]'))`,
        );
      }
      await client.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: [] });
    }

    const rect = await evaluateValue(client, `(() => { const r = document.getElementById("fixture").getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; })()`);
    const shot = await client.send("Page.captureScreenshot", { format: "png", clip: { ...rect, scale: 1 }, captureBeyondViewport: true });
    writeFileSync(path.join(out, `react.${scheme}.png`), Buffer.from(shot.data, "base64"));
    writeFileSync(
      path.join(out, `react.${scheme}.layout.json`),
      `${JSON.stringify({ source: "react", unit, scheme, scale: VIEWPORT.deviceScaleFactor, ...dump }, null, 2)}\n`,
    );
    console.log(`${unit} ${scheme}: ${dump.nodes.length} nodes, ${Math.round(rect.width)}x${Math.round(rect.height)}`);
  }
} finally {
  client?.close();
  chrome.kill();
  await server.close();
}
