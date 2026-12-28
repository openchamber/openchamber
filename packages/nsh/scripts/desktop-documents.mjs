import { copyFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bundleDocuments } from "./document-bundle.mjs";

const folder = resolve(process.argv[2]);

writeFileSync(join(folder, "documents.mjs"), await bundleDocuments({
  entry: join(dirname(fileURLToPath(import.meta.url)), "document-reader.mjs"),
  target: "node",
  sqliteAddress: (path) => {
    copyFileSync(path, join(folder, "documents.wasm"));
    return `(await import("node:url")).fileURLToPath(new URL("documents.wasm", import.meta.url))`;
  },
  plugins: [{
    name: "sqlite-in-node",
    setup(build) {
      build.onResolve({ filter: /sql-wasm-browser\.js$/ }, ({ path, importer }) => ({
        path: Bun.resolveSync(path.replace("sql-wasm-browser", "sql-wasm"), dirname(importer)),
      }));
    },
  }],
}));
