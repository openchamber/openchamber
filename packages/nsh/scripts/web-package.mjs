// The web player resolves ImageAsset keys through #nsh-app. Give it the
// drawings in the document, so tint, size and the native assets stay intact.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { namesEarlyStart } from "./web-early.mjs";
import { writeFormulas } from "./web-formulas.mjs";
import { listSharedSides } from "./web-sides.mjs";
import { requestStartOf } from "./web-start-site.mjs";

const args = process.argv.slice(2);
function option(...names) {
  for (const [i, arg] of args.entries()) {
    if (names.includes(arg)) return args[i + 1];
    for (const name of names) {
      if (arg.startsWith(`${name}=`)) return arg.slice(name.length + 1);
      if (name === "-o" && arg.startsWith(name)) return arg.slice(2);
    }
  }
}

const name = option("--name") ?? JSON.parse(readFileSync("nsh.json", "utf8")).name;
const site = resolve(option("--out", "-o") ?? ".nsh/out", name);
const index = join(site, "index.html");
const html = readFileSync(index, "utf8");
const tag = /(<script[^>]* id="nsh-app"[^>]*>)([\s\S]*?)(<\/script>)/;
const match = html.match(tag);
if (!match) throw new Error(`Missing NSH web manifest in ${index}`);
const manifestLink = '<link rel="manifest"';
if (!html.includes(manifestLink)) throw new Error(`Missing install manifest link in ${index}`);
const app = JSON.parse(match[2]);
for (const key of Object.keys(app.assets)) {
  // File types and other feature artwork stay on demand.
  if (!/^src\/ui\/(?:(?:icons|toast-icons|provider-logos)\/)?[\w.-]+\.svg$/.test(key)) continue;
  const svg = readFileSync(key, "utf8");
  app.assets[key] = `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
const unlisted = listSharedSides(app.sides ?? {});
if (unlisted.length) console.log(`The page now loads ${unlisted.join(", ")}, which nsh did not list for every part of the engine that uses it`);
const encoded = JSON.stringify(app).replaceAll("<", "\\u003c");

const splash = `(() => {
  let mode, light, dark;
  try {
    mode = localStorage.getItem("themeMode");
    light = localStorage.getItem("splashBgLight");
    dark = localStorage.getItem("splashBgDark");
  } catch {}
  const isDark = mode === "dark" || (mode !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  const sheet = new CSSStyleSheet();
  sheet.insertRule("html, body {}");
  sheet.cssRules[0].style.backgroundColor = isDark ? "#151313" : "#FFFCF0";
  const saved = isDark ? dark : light;
  if (saved) sheet.cssRules[0].style.backgroundColor = saved;
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
})();
`;
const splashFile = `openchamber-splash.${createHash("sha256").update(splash).digest("hex").slice(0, 10)}.js`;
writeFileSync(join(site, splashFile), splash);
const documents = execFileSync("bun", [join(dirname(fileURLToPath(import.meta.url)), "web-documents.mjs"), site], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
const touchIcons = ["180x180", "167x167", "152x152"].map((size) => `<link rel="apple-touch-icon" sizes="${size}" href="apple-touch-icon-${size}.png">\n`).join("");
const written = html
  .replace(tag, () => match[1] + encoded + match[3])
  .replace(manifestLink, () => `${touchIcons}${manifestLink} crossorigin="use-credentials"`)
  .replace("</head>", `<script src="${splashFile}"></script>\n<meta name="openchamber-documents" content="${documents}">\n<meta name="openchamber-formulas" content="${writeFormulas(site)}">\n</head>`);
writeFileSync(index, namesEarlyStart(written, readFileSync("src/web/page/surfaces.ts", "utf8")));
requestStartOf(site);
const output = readFileSync(index);
if (existsSync(index + ".gz")) writeFileSync(index + ".gz", gzipSync(output));
if (existsSync(index + ".br")) writeFileSync(index + ".br", brotliCompressSync(output));

for (const packed of ["", ".gz", ".br"]) rmSync(join(site, "manifest.webmanifest" + packed), { force: true });

const web = resolve(dirname(fileURLToPath(import.meta.url)), "../../web");
execFileSync("bun", ["build", join(web, "src/sw.ts"), "--outfile", join(site, "sw.js"), "--target=browser", "--format=iife", "--minify", "--define", "self.__WB_MANIFEST=[]"], { stdio: ["ignore", "ignore", "inherit"] });
for (const icon of ["pwa-192.png", "pwa-512.png", "pwa-maskable-192.png", "pwa-maskable-512.png", "apple-touch-icon-180x180.png", "apple-touch-icon-167x167.png", "apple-touch-icon-152x152.png", "favicon-32.png", "favicon-16.png"]) {
  copyFileSync(join(web, "public", icon), join(site, icon));
}
