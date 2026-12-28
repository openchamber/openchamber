import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bundleDocuments } from "./document-bundle.mjs";
import { writeHashed } from "./web-files.mjs";

const site = resolve(process.argv[2]);
const ui = resolve(dirname(fileURLToPath(import.meta.url)), "../../ui");

const write = (stem, extension, bytes) => writeHashed(site, stem, extension, bytes);

console.log(write("openchamber-documents", "js", await bundleDocuments({
  entry: join(ui, "src/components/views/files/previews/document.worker.ts"),
  target: "browser",
  sqliteAddress: (path) => `new URL(${JSON.stringify(write("openchamber-sqlite", "wasm", readFileSync(path)))}, self.location.href).href`,
})));
