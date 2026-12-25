import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compile } from "tailwindcss";

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const target = path.join(packageDir, "src/web/page/utilities.generated.json");
const words = new Set();
for (const file of readdirSync(path.join(packageDir, "src"), { recursive: true })) {
  if (!/\.tsx?$/.test(file) || file.startsWith(path.join("web", "page"))) continue;
  for (const word of readFileSync(path.join(packageDir, "src", file), "utf8").split(/[\s"'`{}<>]+/)) {
    if (!/^[!@a-z-]/.test(word) || word.length >= 160) continue;
    words.add(word).add(word.replace(/[,;)]+$/, ""));
  }
}
const { dark } = JSON.parse(readFileSync(path.join(packageDir, "theme/themes/openchamber.theme.json"), "utf8")).cssVars;
const names = Object.keys(dark).filter((name) => !name.startsWith("font-"));
const theme = readFileSync(fileURLToPath(import.meta.resolve("tailwindcss/theme.css")), "utf8");
const { build } = await compile(`@layer theme;
${theme}
@theme inline { ${names.map((name) => `--color-${name.replace(/^color-/, "")}: var(--p-${name});`).join("\n")} }
@custom-variant dark (&:where(.nsh-dark, .nsh-dark *));
@custom-variant disabled (&:is([aria-disabled="true"], [data-off]));
@custom-variant checked (&:is([aria-checked="true"], [data-checked]));
@custom-variant indeterminate (&:is([aria-checked="mixed"], [data-indeterminate]));
@custom-variant selected (&:is([aria-selected="true"], [data-selected]));
@utility tint-current { --pg: 0; }
@tailwind utilities;`, { loadStylesheet: async () => { throw new Error("no stylesheet to load"); } });
const css = build([...words].sort()).replaceAll(':where(.group):is([aria-disabled="true"], [data-off]) *', ":where(.group.pg-off *)");
const output = JSON.stringify({ tokens: names.filter((name) => css.includes(`var(--p-${name})`)), css: css.split("\n") }, null, 0).replaceAll('","', '",\n"') + "\n";
if (process.argv.includes("--print")) process.stdout.write(output);
else writeFileSync(target, output);
