import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, gzipSync } from "node:zlib";

const site = resolve(process.argv[2]);
const ui = resolve(dirname(fileURLToPath(import.meta.url)), "../../ui");

function write(stem, extension, bytes) {
  const name = `${stem}.${createHash("sha256").update(bytes).digest("hex").slice(0, 10)}.${extension}`;
  const path = join(site, name);
  writeFileSync(path, bytes);
  if (process.env.OPENCHAMBER_NSH_UNCOMPRESSED) return name;
  writeFileSync(`${path}.gz`, gzipSync(bytes));
  writeFileSync(`${path}.br`, brotliCompressSync(bytes));
  return name;
}

const built = await Bun.build({
  entrypoints: [join(ui, "src/components/views/files/previews/document.worker.ts")],
  target: "browser",
  format: "esm",
  minify: true,
  plugins: [{
    name: "openchamber-documents",
    setup(build) {
      build.onResolve({ filter: /\.wasm\?url$/ }, ({ path, importer }) => ({
        path: Bun.resolveSync(path.slice(0, -"?url".length), dirname(importer)), namespace: "site-file",
      }));
      build.onLoad({ filter: /.*/, namespace: "site-file" }, ({ path }) => ({
        contents: `export default new URL(${JSON.stringify(write("openchamber-sqlite", "wasm", readFileSync(path)))}, self.location.href).href;`,
        loader: "js",
      }));
      build.onLoad({ filter: /workbook[\\/]ironcalc\.ts$/ }, () => ({
        contents: `export const loadIronCalc = async () => { throw new Error("The formula engine is not in this worker"); };`,
        loader: "js",
      }));
    },
  }],
});
if (!built.success) throw new AggregateError(built.logs, "The document worker did not build");
console.log(write("openchamber-documents", "js", Buffer.from(await built.outputs[0].arrayBuffer())));
