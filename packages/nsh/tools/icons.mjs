import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const out = path.join(root, "src", "ui", "icons");
const sprite = readFileSync(path.resolve(root, "../ui/src/components/icon/sprite.ts"), "utf8");
const names = JSON.parse(readFileSync(path.join(out, "names.json"), "utf8"));
const check = process.argv.includes("--check");

const drawings = new Map([...sprite.matchAll(/^\s+"([\w-]+)": `([^`]*)`,?$/gm)].map((match) => [match[1], match[2]]));
const missing = names.filter((name) => !drawings.has(name));
if (missing.length) {
  console.error(`not in packages/ui's sprite: ${missing.join(", ")}`);
  process.exit(1);
}

const identifier = (name) => `icon_${name.replace(/-/g, "_")}`;
const files = new Map();
for (const name of names) {
  const body = drawings.get(name).replaceAll('fill="currentColor"', 'fill="#000"').replaceAll('stroke="currentColor"', 'stroke="#000"');
  files.set(`${name}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">${body}</svg>\n`);
}
files.set(
  "index.ts",
  [
    ...names.map((name) => `import ${identifier(name)} from "./${name}.svg";`),
    "",
    "export const icons = {",
    ...names.map((name) => `  ${JSON.stringify(name)}: ${identifier(name)},`),
    "};",
    "",
    "export type IconName = keyof typeof icons;",
    "",
  ].join("\n"),
);

const stale = [...files].filter(([file, text]) => {
  try {
    return readFileSync(path.join(out, file), "utf8") !== text;
  } catch {
    return true;
  }
});
const extra = readdirSync(out).filter((file) => file !== "names.json" && !files.has(file));
if (check) {
  if (stale.length || extra.length) {
    console.error(`stale icons (run node tools/icons.mjs): ${[...stale.map(([file]) => file), ...extra].join(", ")}`);
    process.exit(1);
  }
  console.log(`${names.length} icons are current`);
} else {
  for (const file of extra) rmSync(path.join(out, file));
  mkdirSync(out, { recursive: true });
  for (const [file, text] of stale) writeFileSync(path.join(out, file), text);
  console.log(`${names.length} icons in ${path.relative(process.cwd(), out)}`);
}
