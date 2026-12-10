import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const source = process.argv[2] ?? path.resolve(root, "../ui/node_modules/gemoji/index.js");
const { gemoji } = await import(path.resolve(source));
const lines = gemoji.map((entry) => {
  const columns = [entry.emoji, entry.names.join(",")];
  if (entry.tags.length) columns.push(entry.tags.join(","));
  return columns.join("\t");
});
const file = path.join(root, "ext", "openchamber-native", "data", "gemoji.tsv");
mkdirSync(path.dirname(file), { recursive: true });
writeFileSync(file, `${lines.join("\n")}\n`);
console.log(`wrote ${path.relative(process.cwd(), file)}: ${lines.length} emoji`);
