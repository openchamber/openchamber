import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { themes } from "../../ui/src/lib/theme/themes/index.ts";

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/state/built-in-themes.generated.ts");
const entries = themes.map(({ metadata, ...look }) => `  [${JSON.stringify(metadata)}, ${JSON.stringify(JSON.stringify(look))}],`);
const source = [
  'import type { Theme } from "@/types/theme";',
  "",
  "export const BUILT_IN_THEMES: [metadata: Theme[\"metadata\"], look: string][] = [",
  ...entries,
  "];",
  "",
].join("\n");

if (!process.argv.includes("--check")) writeFileSync(file, source);
else if (readFileSync(file, "utf8") !== source) {
  console.error("stale built-in themes (run bun theme/built-in.mjs)");
  process.exit(1);
}
