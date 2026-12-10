import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import type { CaseRecord } from "./runner";

const [target, outFile, mode] = process.argv.slice(2);
if (!target || !outFile) {
  console.error("usage: bun tools/shared-ts/record.ts <test file | module> <out.json> [--graph]");
  process.exit(2);
}
const graphOnly = mode === "--graph";

const DIVERGENT_APIS: Array<[string, RegExp]> = [
  ["Intl", /\bIntl\s*\./],
  ["localeCompare", /\.localeCompare\s*\(/],
  ["toLocaleString", /\.toLocale(?:Date|Time)?String\s*\(/],
  ["structuredClone", /\bstructuredClone\s*\(/],
];
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["']([^"']+)["']/g;
const TEST_FILE = /\.(?:test|cases)\.[cm]?[jt]sx?$/;

const here = import.meta.dir;
const facade = path.join(here, "bun-test.ts");
const runner = path.join(here, "runner.ts");
const uiSource = path.resolve(here, "../../../ui/src");
const absoluteTarget = path.resolve(target);
type Loader = "ts" | "tsx" | "js" | "jsx";
const loaders = new Map<string, Loader>([[".ts", "ts"], [".mts", "ts"], [".tsx", "tsx"], [".js", "js"], [".mjs", "js"], [".cjs", "js"], [".jsx", "jsx"]]);

const transpilers = Object.fromEntries((["ts", "tsx", "js", "jsx"] as const).map((loader) => [loader, new Bun.Transpiler({ loader, trimUnusedImports: true })]));

const files = new Set<string>();
const packages = new Set<string>();
const apis: Record<string, string[]> = {};
let aliased = false;

const work = mkdtempSync(path.join(tmpdir(), "shared-ts-"));
const relative = (file: string) => (file.startsWith(uiSource) ? path.relative(uiSource, file) : path.relative(path.dirname(uiSource), file));
interface Outcome {
  status: "graph" | "graph-only" | "load-error" | "ran";
  reason?: string;
  cases?: CaseRecord[];
}

const finish = (result: Outcome): never => {
  const graph = [...files].filter((file) => (graphOnly || file !== absoluteTarget) && !file.startsWith(here) && !file.startsWith(work)).map(relative).sort();
  writeFileSync(outFile, `${JSON.stringify({ file: relative(absoluteTarget), graph, packages: [...packages].sort(), apis, aliased, ...result }, null, 1)}\n`);
  rmSync(work, { recursive: true, force: true });
  process.exit(0);
};

const resolveAlias = (specifier: string): string | null => {
  const base = path.join(uiSource, specifier.slice(2));
  for (const candidate of [base, ...[".ts", ".tsx", ".js", ".json"].map((ext) => base + ext), ...["index.ts", "index.tsx", "index.js"].map((name) => path.join(base, name))]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
};

if (!graphOnly && /\.[jt]sx$/.test(absoluteTarget)) finish({ status: "graph", reason: "the test file is JSX" });

const entry = path.join(work, "entry.ts");
writeFileSync(
  entry,
  graphOnly
    ? `import * as module from ${JSON.stringify(absoluteTarget)};\n(globalThis as Record<string, unknown>).sharedTsModule = module;\n`
    : `import ${JSON.stringify(absoluteTarget)};\nexport { run } from ${JSON.stringify(runner)};\n`,
);

let build: Awaited<ReturnType<typeof Bun.build>>;
try {
  build = await Bun.build({
    entrypoints: [entry],
    outdir: path.join(work, "out"),
    target: "bun",
    format: "esm",
    plugins: [
      {
        name: "shared-ts",
        setup(builder) {
          builder.onResolve({ filter: /^bun:test$/ }, () => ({ path: facade }));
          builder.onResolve({ filter: /^@\// }, (args) => {
            const file = resolveAlias(args.path);
            if (!file) throw new Error(`cannot resolve ${args.path}`);
            return { path: file };
          });
          builder.onResolve({ filter: /^(?![./]|@\/)/ }, (args) => {
            packages.add(args.path);
            return { path: args.path, external: true };
          });
          builder.onLoad({ filter: /\.[cm]?[jt]sx?$/ }, async (args) => {
            files.add(args.path);
            const contents = (await Bun.file(args.path).text()).replace(/(["'])bun:test\1/g, JSON.stringify(facade));
            for (const [, specifier] of contents.matchAll(SPECIFIER)) {
              if (specifier.startsWith("node:") || specifier.startsWith("bun:") || builtinModules.includes(specifier)) packages.add(specifier);
            }
            if (args.path.startsWith(uiSource) && !TEST_FILE.test(args.path)) {
              const code = transpilers[loaders.get(path.extname(args.path)) ?? "ts"].transformSync(contents);
              const found = DIVERGENT_APIS.filter(([, pattern]) => pattern.test(code)).map(([name]) => name);
              if (found.length > 0) apis[relative(args.path)] = found;
              if (/(?:\bfrom\s*|\bimport\s*)["']@\//.test(code)) aliased = true;
            }
            return { contents, loader: loaders.get(path.extname(args.path)) ?? "ts" };
          });
        },
      },
    ],
  });
} catch (error) {
  const message = error instanceof AggregateError ? error.errors.map((e) => String(e?.message ?? e)).join("; ") : String(error instanceof Error ? error.message : error);
  finish({ status: "graph", reason: `bundle failed: ${message.slice(0, 300)}` });
}

if (graphOnly) finish({ status: "graph-only" });
if (!build!.success) finish({ status: "graph", reason: `bundle failed: ${build!.logs.map((log) => log.message).join("; ").slice(0, 300)}` });
if (packages.size > 0) finish({ status: "graph", reason: `imports ${[...packages].sort().join(", ")}` });
const jsx = [...files].find((file) => /\.[jt]sx$/.test(file));
if (jsx) finish({ status: "graph", reason: `imports JSX ${relative(jsx)}` });

const bundle = build!.outputs.find((output) => output.kind === "entry-point")!.path;
try {
  // SAFETY: the entry written above re-exports run from runner.ts.
  const module = (await import(bundle)) as { run: () => Promise<CaseRecord[]> };
  finish({ status: "ran", cases: await module.run() });
} catch (error) {
  finish({ status: "load-error", reason: error instanceof Error ? `${error.name}: ${error.message}`.slice(0, 300) : String(error) });
}
