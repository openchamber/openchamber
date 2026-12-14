import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const packageDir = path.resolve(here, "../..");
const source = path.resolve(packageDir, "../electron/menu-locales.mjs");
const target = path.join(packageDir, "src/desktop/menu-labels.generated.ts");

const { MENU_LOCALE_DICTIONARIES } = await import(pathToFileURL(source).href);
const english = MENU_LOCALE_DICTIONARIES.en;
const keys = Object.keys(english).filter((key) => !key.startsWith("dock.") && !key.startsWith("splash."));

const lines = [
  `export type MenuLabelKey = ${keys.map((key) => JSON.stringify(key)).join(" | ")};`,
  "",
  "export const MENU_LABELS = {",
];
for (const [locale, dictionary] of Object.entries(MENU_LOCALE_DICTIONARIES)) {
  lines.push(`  ${JSON.stringify(locale)}: {`);
  for (const key of keys) {
    const label = dictionary[key] ?? english[key];
    lines.push(`    ${JSON.stringify(key)}: ${JSON.stringify(label)},`);
  }
  lines.push("  },");
}
lines.push("} satisfies Record<string, Record<MenuLabelKey, string>>;", "", "export type MenuLocale = keyof typeof MENU_LABELS;", "");
const text = lines.join("\n");

if (process.argv.includes("--check")) {
  let current = "";
  try {
    current = readFileSync(target, "utf8");
  } catch {
    current = "";
  }
  if (current !== text) {
    console.error(`${path.relative(process.cwd(), target)} is stale: run node tools/desktop/menu-labels.mjs`);
    process.exit(1);
  }
} else {
  writeFileSync(target, text);
}
