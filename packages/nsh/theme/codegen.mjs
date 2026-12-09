import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
const out = path.join(here, "themes");
const check = process.argv.includes("--check");

const familyOf = (id) => id.replace(/-(light|dark)$/, "");

process.chdir(path.resolve(here, "..", "..", "ui"));

const server = await createServer({ configFile: path.join(here, "..", "reference", "react", "vite.config.mjs") });
await server.listen();
const port = await reservePort();
const profile = resolveProfileDir(undefined, "nsh-theme-codegen");
const chrome = launchChrome({ chrome: resolveChrome(undefined), profileDir: profile.dir, port, headless: true });
profile.removeAfter(chrome);
let client;
const files = new Map();
try {
  client = new CdpClient((await createPageTarget(port)).webSocketDebuggerUrl);
  await client.connect();
  await client.send("Page.enable");
  const loaded = client.once("Page.loadEventFired", 60_000);
  await client.send("Page.navigate", { url: `${server.resolvedUrls.local[0]}tokens.html` });
  await loaded;
  const deadline = Date.now() + 60_000;
  while (!(await evaluateValue(client, "typeof window.readTokens === 'function'"))) {
    if (Date.now() > deadline) throw new Error("the tokens page did not load");
    await wait(100);
  }
  const themes = await evaluateValue(client, "window.tokenThemes");
  const families = new Map();
  for (const theme of themes) {
    const family = families.get(familyOf(theme.id)) ?? {};
    family[theme.variant] = await evaluateValue(client, `window.readTokens(${JSON.stringify(theme.id)})`);
    families.set(familyOf(theme.id), family);
  }
  for (const [family, { light, dark }] of families) {
    const theme = { cssVars: { light: light ?? dark, dark: dark ?? light } };
    files.set(`${family}.theme.json`, `${JSON.stringify(theme, null, 2)}\n`);
  }
} finally {
  client?.close();
  chrome.kill();
  await server.close();
}

if (check) {
  const written = existsSync(out) ? readdirSync(out) : [];
  const stale = [
    ...[...files].filter(([name, text]) => !existsSync(path.join(out, name)) || readFileSync(path.join(out, name), "utf8") !== text).map(([name]) => name),
    ...written.filter((name) => !files.has(name)),
  ];
  if (stale.length) {
    console.error(`stale theme files (run node theme/codegen.mjs): ${stale.join(", ")}`);
    process.exit(1);
  }
  console.log(`${files.size} theme files are current`);
} else {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const [name, text] of files) writeFileSync(path.join(out, name), text);
  console.log(`wrote ${files.size} themes to ${path.relative(process.cwd(), out)}`);
}
