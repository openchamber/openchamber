import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Writes units/<name>.html: each unit's React capture next to its NSH window
// shot, light and dark, with both tree comparers' summaries, and the
// remaining visible differences from units/<name>.differences.json.
//
//   node tools/units-gallery.mjs primitives-b [--reference-cli <ref.mjs>]

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const args = process.argv.slice(2);
const name = args.find((arg) => !arg.startsWith("--"));
const at = args.indexOf("--reference-cli");
const referenceCli = at >= 0 ? args[at + 1] : process.env.OPENCHAMBER_REFERENCE_CLI;
if (!name) {
  console.error("usage: units-gallery.mjs <name> [--reference-cli <ref.mjs>]");
  process.exit(2);
}
const spec = JSON.parse(readFileSync(path.join(root, "units", `${name}.differences.json`), "utf8"));
const SCHEMES = ["light", "dark"];

const escape = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const pngSize = (file) => {
  const bytes = readFileSync(file);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
};

const run = (command, commandArgs) => {
  try {
    return execFileSync(command, commandArgs, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    if (typeof error.stdout === "string" && error.stdout) return error.stdout;
    throw error;
  }
};

const summaries = (unit, scheme) => {
  const react = `units/${unit.id}/react.${scheme}.layout.json`;
  const nsh = `units/${unit.id}/nsh.${scheme}.layout.json`;
  if (!existsSync(path.join(root, react)) || !existsSync(path.join(root, nsh))) return { layout: "no dump", tree: "no dump", detail: "" };
  const skip = unit.skip ? ["--skip", unit.skip] : [];
  const layout = run("node", ["tools/compare-layout.mjs", react, nsh, ...skip]);
  const tree = referenceCli ? run("node", [referenceCli, "compare", react, nsh]) : "";
  return {
    layout: layout.trim().split("\n").at(-1),
    tree: tree.trim().split("\n").at(-1) ?? "",
    detail: `${layout.trim()}\n\n${tree.trim()}`,
  };
};

const image = (unit, side, scheme) => {
  const file = `${unit.id}/${side}.${scheme}.png`;
  return existsSync(path.join(root, "units", file)) ? file : null;
};

const crop = (unit, side, scheme, [x, y, width, height], zoom) => {
  const file = image(unit, side, scheme);
  if (!file) return `<div class="crop missing" style="width:${width * zoom}px;height:${height * zoom}px">no ${side} shot</div>`;
  const size = pngSize(path.join(root, "units", file));
  const scale = side === "react" ? 2 : size.width / unit.width;
  return `<div class="crop" style="width:${width * zoom}px;height:${height * zoom}px;background-image:url('${file}');background-size:${(size.width / scale) * zoom}px ${(size.height / scale) * zoom}px;background-position:-${x * zoom}px -${y * zoom}px"></div>`;
};

const units = spec.units.map((unit) => {
  const react = path.join(root, "units", unit.id, "react.light.png");
  return { ...unit, width: existsSync(react) ? pngSize(react).width / 2 : 0 };
});

const pairs = units.flatMap((unit) =>
  SCHEMES.map((scheme) => {
    const result = summaries(unit, scheme);
    const react = image(unit, "react", scheme);
    const macos = image(unit, "macos", scheme);
    return `<section class="pair" id="${unit.id}-${scheme}">
  <h2>${escape(unit.title)}, ${scheme} <small>${escape(unit.id)}</small></h2>
  <p class="verdict">compare-layout: ${escape(result.layout)}${result.tree ? ` &middot; ref.mjs compare: ${escape(result.tree)}` : ""}</p>
  <div class="frames">
    <figure><figcaption>React</figcaption>${react ? `<img src="${react}" alt="React ${escape(unit.id)} ${scheme}">` : "<p>no capture</p>"}</figure>
    <figure><figcaption>NSH, macOS window</figcaption>${macos ? `<img src="${macos}" alt="NSH ${escape(unit.id)} ${scheme}">` : "<p>no window shot</p>"}</figure>
  </div>
  <details><summary>Comparer output</summary><pre>${escape(result.detail)}</pre></details>
</section>`;
  }),
);

const byId = new Map(units.map((unit) => [unit.id, unit]));
const items = spec.items.map(
  (item) => `<article class="difference">
  <h3>${escape(item.title)}</h3>
  <p>${escape(item.what)}</p>
  <p class="cause"><b>Cause:</b> ${escape(item.cause)}</p>
  ${item.remove ? `<p class="cause"><b>What removes it:</b> ${escape(item.remove)}</p>` : ""}
  <div class="crops">${(item.crops ?? [])
    .map((c) => {
      const unit = byId.get(c.unit) ?? { id: c.unit, width: 0 };
      return `<div class="crop-pair"><span>${escape(c.unit)}, ${c.scheme}</span>${crop(unit, "react", c.scheme, c.rect, c.zoom ?? 3)}${crop(unit, "macos", c.scheme, c.rect, c.zoom ?? 3)}</div>`;
    })
    .join("")}</div>
</article>`,
);

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escape(spec.title)}</title>
<style>
  body { margin: 24px; font: 14px/1.5 -apple-system, system-ui, sans-serif; color: #262521; background: #fdfcfa; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  h2 { font-size: 16px; margin: 32px 0 4px; }
  h2 small { font-weight: 400; color: #696960; margin-left: 8px; }
  .intro { max-width: 960px; color: #46463f; }
  .verdict { margin: 0 0 8px; font-size: 12px; color: #46463f; }
  nav { columns: 3; font-size: 13px; max-width: 960px; }
  .frames { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; align-items: start; }
  .frames figure { margin: 0; }
  .frames figcaption { font-size: 12px; color: #696960; }
  .frames img { max-width: 100%; display: block; border: 1px solid #e6e2de; }
  pre { font-size: 12px; background: #f3f2f0; padding: 12px; overflow-x: auto; }
  .difference { border-top: 1px solid #e6e2de; padding: 12px 0; }
  .difference h3 { margin: 0 0 4px; font-size: 15px; }
  .difference p { margin: 4px 0; max-width: 960px; }
  .cause { color: #46463f; }
  .crops { display: flex; flex-wrap: wrap; gap: 16px; margin-top: 8px; }
  .crop-pair { display: flex; flex-direction: column; gap: 4px; }
  .crop-pair span { font-size: 12px; color: #696960; }
  .crop { image-rendering: pixelated; background-repeat: no-repeat; border: 1px solid #e6e2de; }
  .crop + .crop { border-color: #b35017; }
  .missing { display: grid; place-items: center; font-size: 12px; color: #696960; }
</style>
</head>
<body>
<h1>${escape(spec.title)}</h1>
<p class="intro">${escape(spec.intro)}</p>
<nav>${units.map((unit) => `<div><a href="#${unit.id}-light">${escape(unit.title)}</a></div>`).join("")}</nav>
<p><a href="#differences">Remaining visible differences</a> &middot; <a href="screens.html">The screens</a></p>
${pairs.join("\n")}
<h2 id="differences">Remaining visible differences</h2>
<p class="intro">Each crop shows React first, NSH second (orange frame), zoomed. ${escape(spec.note ?? "")}</p>
${items.join("\n")}
</body>
</html>
`;
writeFileSync(path.join(root, "units", `${name}.html`), html);
console.log(`wrote units/${name}.html (${units.length} units)`);
