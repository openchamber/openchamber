import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const source = path.resolve(root, "../ui/src/assets/provider-logos");
const out = path.join(root, "src", "ui", "provider-logos");
const check = process.argv.includes("--check");

const identifier = (name) => `logo_${name.replace(/[^a-z0-9]/gi, "_")}`;
const names = readdirSync(source)
  .filter((file) => file.endsWith(".svg"))
  .map((file) => file.slice(0, -4).toLowerCase())
  .sort();
const files = new Map(names.map((name) => [`${name}.svg`, readFileSync(path.join(source, `${name}.svg`), "utf8")]));
files.set(
  "index.ts",
  [
    'import type { ImageAsset } from "nsh";',
    "",
    ...names.map((name) => `import ${identifier(name)} from "./${name}.svg";`),
    "",
    "export const bundledProviderLogos = {",
    ...names.map((name) => `  ${JSON.stringify(name)}: ${identifier(name)},`),
    "} satisfies Record<string, ImageAsset>;",
    "",
  ].join("\n"),
);

const written = (() => {
  try {
    return readdirSync(out);
  } catch {
    return [];
  }
})();
const stale = [
  ...[...files].filter(([file, text]) => {
    try {
      return readFileSync(path.join(out, file), "utf8") !== text;
    } catch {
      return true;
    }
  }).map(([file]) => file),
  ...written.filter((file) => !files.has(file)),
];
if (check) {
  if (stale.length) {
    console.error(`stale provider logos (run node tools/provider-logos.mjs): ${stale.join(", ")}`);
    process.exit(1);
  }
  console.log(`${names.length} provider logos are current`);
} else {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const [file, text] of files) writeFileSync(path.join(out, file), text);
  console.log(`${names.length} provider logos in src/ui/provider-logos`);
}
