import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const packageDir = path.resolve(here, "../..");
const electronDir = path.resolve(packageDir, "../electron");
const target = path.join(packageDir, "src/desktop/tray-assets.generated.ts");

const { TRAY_LOCALE_DICTIONARIES } = await import(pathToFileURL(path.join(electronDir, "tray-locales.mjs")).href);
const english = TRAY_LOCALE_DICTIONARIES.en;
const keys = Object.keys(english);
const statusDir = path.join(electronDir, "resources/icons/tray/status");
const statuses = ["busy", "retry", "error", "unseen", "blank"];
const glyph = readFileSync(path.join(electronDir, "resources/icons/tray/tray-glyph.svg"), "utf8").trim();

const lines = [
  `export type TrayLabelKey = ${keys.map((key) => JSON.stringify(key)).join(" | ")};`,
  "",
  "export const TRAY_LABELS = {",
];
for (const [locale, dictionary] of Object.entries(TRAY_LOCALE_DICTIONARIES)) {
  lines.push(`  ${JSON.stringify(locale)}: {`);
  for (const key of keys) lines.push(`    ${JSON.stringify(key)}: ${JSON.stringify(dictionary[key] ?? english[key])},`);
  lines.push("  },");
}
lines.push("} satisfies Record<string, Record<TrayLabelKey, string>>;", "");
lines.push("export type TrayStatus = " + statuses.map((status) => JSON.stringify(status)).join(" | ") + ";", "");
lines.push("export const TRAY_STATUS_ICONS = {");
for (const status of statuses) {
  const bytes = readFileSync(path.join(statusDir, `${status}@2x.png`)).toString("base64");
  lines.push(`  ${status}: "data:image/png;base64,${bytes}",`);
}
lines.push("} satisfies Record<TrayStatus, string>;", "");
lines.push(`export const TRAY_GLYPH_SVG = ${JSON.stringify(glyph)};`, "");
const text = lines.join("\n");

if (process.argv.includes("--check")) {
  let current = "";
  try {
    current = readFileSync(target, "utf8");
  } catch {
    current = "";
  }
  if (current !== text) {
    console.error(`${path.relative(process.cwd(), target)} is stale: run node tools/desktop/tray-assets.mjs`);
    process.exit(1);
  }
} else {
  writeFileSync(target, text);
}
