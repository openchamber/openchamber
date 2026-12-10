import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const repo = path.resolve(root, "..", "..");
const cli = process.env.OPENCHAMBER_REFERENCE_CLI ?? path.join(repo, "scripts", "reference", "ref.mjs");
const SCREENS = ["chat", "settings"];
const SCHEMES = ["light", "dark"];
const WINDOW = { width: 1440, height: 900 };
const pageOnly = process.argv.includes("--page");
const keepReference = process.argv.includes("--keep-reference");

if (!pageOnly && !existsSync(cli)) {
  console.error(`no reference CLI at ${cli}; set OPENCHAMBER_REFERENCE_CLI to scripts/reference/ref.mjs of a checkout that has it`);
  process.exit(2);
}

const run = (command, args) => execFileSync(command, args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

const collect = (screen, scheme) => {
  const dir = path.join(root, "units", screen);
  mkdirSync(dir, { recursive: true });
  if (!keepReference) {
    const read = JSON.parse(run("node", [cli, "get", `screen:${screen}`, "--theme", scheme, "--width", String(WINDOW.width), "--height", String(WINDOW.height)]));
    copyFileSync(read.shot, path.join(dir, `react.${scheme}.png`));
    copyFileSync(read.tree, path.join(dir, `react.${scheme}.tree.json`));
  }
  const dump = run(path.join(root, "scripts", "layout-dump.sh"), [screen, scheme, "--oc", "--width", String(WINDOW.width), "--height", String(WINDOW.height)]);
  writeFileSync(path.join(dir, `nsh.${scheme}.tree.json`), dump);
  let hints;
  try {
    hints = run("node", [cli, "compare", path.join(dir, `react.${scheme}.tree.json`), path.join(dir, `nsh.${scheme}.tree.json`)]);
  } catch (error) {
    if (error.status !== 1) throw error;
    hints = error.stdout;
  }
  writeFileSync(path.join(dir, `compare.${scheme}.txt`), hints);
  console.log(`${screen} ${scheme}: ${hints.trim().split("\n").at(-1)}`);
};

const escape = (text) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const crop = (screen, scheme, side, [x, y, width, height], zoom, size = WINDOW) =>
  `<div class="crop" style="width:${width * zoom}px;height:${height * zoom}px;background-image:url('${screen}/${side}.${scheme}.png');background-size:${size.width * zoom}px ${size.height * zoom}px;background-position:-${x * zoom}px -${y * zoom}px"></div>`;

const unitSizes = (unit, scheme) => {
  const react = JSON.parse(readFileSync(path.join(root, "units", unit, `react.${scheme}.layout.json`), "utf8")).root;
  const gtk = JSON.parse(readFileSync(path.join(root, "units", unit, `gtk.${scheme}.layout.json`), "utf8")).viewport;
  return { react, gtk };
};

const cropPair = (c) => {
  const zoom = c.zoom ?? 2;
  if (!c.unit) return `<div class="crop-pair"><span>${c.screen}, ${c.scheme}</span>${crop(c.screen, c.scheme, "react", c.rect, zoom)}${crop(c.screen, c.scheme, "macos", c.rect, zoom)}</div>`;
  const sizes = unitSizes(c.unit, c.scheme);
  return `<div class="crop-pair"><span>${c.unit}, ${c.scheme} (React, NSH on GTK)</span>${crop(c.unit, c.scheme, "react", c.rect, zoom, sizes.react)}${crop(c.unit, c.scheme, "linux", c.rect, zoom, sizes.gtk)}</div>`;
};

const page = () => {
  const differences = JSON.parse(readFileSync(path.join(root, "units", "screens.differences.json"), "utf8"));
  const pairs = SCREENS.flatMap((screen) =>
    SCHEMES.map((scheme) => {
      const hints = readFileSync(path.join(root, "units", screen, `compare.${scheme}.txt`), "utf8");
      return `<section class="pair" id="${screen}-${scheme}">
  <h2>${screen}, ${scheme} <small>${escape(hints.trim().split("\n").at(-1))}</small></h2>
  <div class="frames" data-mode="side">
    <figure><figcaption>React</figcaption><img src="${screen}/react.${scheme}.png" alt="React ${screen} ${scheme}"></figure>
    <figure><figcaption>NSH, macOS window</figcaption><img src="${screen}/macos.${scheme}.png" alt="NSH ${screen} ${scheme}"></figure>
  </div>
  <details><summary>Tree comparer output (${screen}/compare.${scheme}.txt)</summary><pre>${escape(hints)}</pre></details>
</section>`;
    }),
  );
  const items = differences.items.map(
    (item) => `<article class="difference">
  <h3>${escape(item.title)}</h3>
  <p>${escape(item.what)}</p>
  <p class="cause"><b>Cause:</b> ${escape(item.cause)}</p>
  ${item.remove ? `<p class="cause"><b>What removes it:</b> ${escape(item.remove)}</p>` : ""}
  <div class="crops">${item.crops.map(cropPair).join("")}</div>
</article>`,
  );
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>OpenChamber on NSH: the look gate</title>
<style>
  body { margin: 24px; font: 14px/1.5 -apple-system, system-ui, sans-serif; color: #262521; background: #fdfcfa; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  h2 { font-size: 16px; margin: 32px 0 8px; }
  h2 small { font-weight: 400; color: #696960; margin-left: 8px; }
  .intro { max-width: 900px; color: #46463f; }
  .controls { position: sticky; top: 0; background: #fdfcfa; padding: 8px 0; z-index: 2; }
  .controls button { font: inherit; padding: 4px 10px; border-radius: 6px; border: 1px solid #ccc; background: #fff; cursor: pointer; }
  .controls button[aria-pressed="true"] { background: #262521; color: #fff; }
  .frames { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .frames figure { margin: 0; }
  .frames figcaption { font-size: 12px; color: #696960; }
  .frames img { width: 100%; display: block; border: 1px solid #e6e2de; }
  body[data-mode="overlay"] .frames { grid-template-columns: 1fr; position: relative; }
  body[data-mode="overlay"] .frames figure + figure { position: absolute; inset: 18px 0 auto 0; mix-blend-mode: difference; }
  body[data-mode="blink"] .frames { grid-template-columns: 1fr; position: relative; }
  body[data-mode="blink"] .frames figure + figure { position: absolute; inset: 18px 0 auto 0; animation: blink 1.2s steps(1) infinite; }
  @keyframes blink { 50% { opacity: 0; } }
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
</style>
</head>
<body data-mode="side">
<h1>OpenChamber on NSH: the look gate</h1>
<p class="intro">${escape(differences.intro)}</p>
<div class="controls">
  <button data-set="side" aria-pressed="true">Side by side</button>
  <button data-set="overlay">Difference overlay</button>
  <button data-set="blink">Blink</button>
  <a href="#differences">Remaining differences</a>
</div>
${pairs.join("\n")}
<h2 id="differences">Remaining visible differences</h2>
<p class="intro">Each crop shows React first, NSH second (orange frame), zoomed. ${escape(differences.note)}</p>
${items.join("\n")}
<script>
  for (const button of document.querySelectorAll("[data-set]")) {
    button.addEventListener("click", () => {
      document.body.dataset.mode = button.dataset.set;
      for (const other of document.querySelectorAll("[data-set]")) other.setAttribute("aria-pressed", String(other === button));
    });
  }
</script>
</body>
</html>
`;
  writeFileSync(path.join(root, "units", "screens.html"), html);
  console.log(`wrote ${path.relative(process.cwd(), path.join(root, "units", "screens.html"))}`);
};

if (!pageOnly) for (const screen of SCREENS) for (const scheme of SCHEMES) collect(screen, scheme);
page();
