import { readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { holder, requestStart } from "./web-start.mjs";

export function requestStartOf(site) {
  const page = join(site, "index.html"), own = join(import.meta.dirname, "..");
  const named = JSON.parse(readFileSync(join(own, "nsh.json"), "utf8")).startChunk;
  const roots = ["src/state/storage.ts", "App.tsx", ...named].map((module) => basename(module).replace(/\.tsx?$/, ".js"));
  const runtime = readFileSync(join(site, JSON.parse(readFileSync(page, "utf8").match(holder("nsh-app"))[2]).runtime), "utf8");
  const folder = readdirSync(site).find((name) => name.startsWith("browser.") && runtime.includes(`${name}/`));
  const host = (names) => folder ? names.map((name) => `${folder}/${name}.js`) : [];
  const html = requestStart(readFileSync(page, "utf8"), {
    roots,
    read: (file) => readFileSync(join(site, file), "utf8"),
    host: { page: host(["runtime", "early", "page", "values"]), app: host(["bootstrap"]), modules: host(["realm", "loader"]) },
  });
  writeFileSync(`${page}.next`, html);
  renameSync(`${page}.next`, page);
}

if (import.meta.main) requestStartOf(process.argv[2]);
