import { dirname } from "node:path";

export async function bundleDocuments({ entry, target, sqliteAddress, plugins = [] }) {
  const built = await Bun.build({
    entrypoints: [entry],
    target,
    format: "esm",
    minify: true,
    plugins: [...plugins, {
      name: "openchamber-documents",
      setup(build) {
        build.onResolve({ filter: /\.wasm\?url$/ }, ({ path, importer }) => ({
          path: Bun.resolveSync(path.slice(0, -"?url".length), dirname(importer)), namespace: "site-file",
        }));
        build.onLoad({ filter: /.*/, namespace: "site-file" }, ({ path }) => ({
          contents: `export default ${sqliteAddress(path)};`,
          loader: "js",
        }));
        build.onLoad({ filter: /workbook[\\/]ironcalc\.ts$/ }, () => ({
          contents: `export const loadIronCalc = async () => { throw new Error("The formula engine is not in this worker"); };`,
          loader: "js",
        }));
      },
    }],
  });
  if (!built.success) throw new AggregateError(built.logs, "The document reader did not build");
  return Buffer.from(await built.outputs[0].arrayBuffer());
}
