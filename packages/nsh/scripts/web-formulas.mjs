import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { writeHashed } from "./web-files.mjs";

const ui = createRequire(new URL("../../ui/package.json", import.meta.url));

export function writeFormulas(site) {
  const katex = dirname(ui.resolve("katex"));
  const css = readFileSync(join(katex, "katex.min.css"), "utf8").replace(/src:url\(fonts\/([\w-]+)\.woff2\)[^;}]*/g, (_, font) =>
    `src:url(${writeHashed(site, font, "woff2", readFileSync(join(katex, "fonts", `${font}.woff2`)))}) format("woff2")`);
  if (/url\((?![\w-]+\.[0-9a-f]{10}\.woff2\))/.test(css)) throw new Error("KaTeX's stylesheet names files that web-formulas.mjs does not know");
  return [
    writeHashed(site, "openchamber-formulas", "js", readFileSync(join(katex, "katex.min.js"))),
    writeHashed(site, "openchamber-formulas", "css", Buffer.from(css)),
  ].join(" ");
}
