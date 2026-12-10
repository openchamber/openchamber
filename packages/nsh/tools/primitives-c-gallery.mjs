import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const units = new URL("../units/", import.meta.url);
const fixtures = [
  "pause-clock", "provider-logo", "radio", "resizable-sidebar-column", "row-tooltip",
  "scrollable-overlay", "select", "skeleton", "sonner", "spinner", "status-image",
  "switch", "text", "textarea", "tooltip",
];
const escape = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

function compare(fixture, scheme) {
  const report = new URL(`${fixture}/compare.${scheme}.txt`, units);
  return existsSync(report)
    ? `<details><summary>Layout comparison</summary><pre>${escape(readFileSync(report, "utf8"))}</pre></details>`
    : "";
}

const pages = fixtures.map((fixture) => `
  <section id="${fixture}">
    <h2>${fixture}</h2>
    ${["light", "dark"].map((scheme) => `
      <h3>${scheme}</h3>
      <div class="pair">${["react", "macos"].map((engine) => {
        const image = `${fixture}/${engine}.${scheme}.png`;
        const caption = engine === "react" ? "React" : "NSH on macOS";
        return `<figure><figcaption>${caption}</figcaption>${
          existsSync(new URL(image, units)) ? `<a href="${image}"><img src="${image}" alt="${fixture}, ${scheme}, ${caption}"></a>` : "<p>No capture.</p>"
        }</figure>`;
      }).join("")}</div>
      ${compare(fixture, scheme)}
    `).join("")}
  </section>`).join("");

writeFileSync(fileURLToPath(new URL("primitives-c.html", units)), `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>OpenChamber on NSH: p–z primitives</title>
<style>
  body { font: 14px/1.5 system-ui, sans-serif; color: #262521; background: #fdfcfa; margin: 24px; }
  h2 { margin-top: 32px; }
  h3 { text-transform: capitalize; }
  .pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
  figure { margin: 0; }
  img { display: block; max-width: 100%; border: 1px solid #e6e2de; }
  pre { overflow-x: auto; }
  @media (max-width: 600px) { .pair { grid-template-columns: 1fr; } }
</style>
<h1>OpenChamber on NSH: p–z primitives</h1>
<p><a href="screens.html">Screen comparisons</a> · <a href="primitives-c.md">Verification and known differences</a></p>
${pages}
</html>
`);
