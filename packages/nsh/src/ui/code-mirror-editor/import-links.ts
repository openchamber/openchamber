export type ImportLink = { start: number; end: number; specifier: string };
export type ListDirectoryNames = (directory: string) => Promise<ReadonlyMap<string, boolean> | null>;
export type ImportResolution = { status: "found"; path: string } | { status: "missing" } | { status: "failed" };

// What comes before a module string: `import x from`, `export … from`, a multi-line import's `} from`, `import`, `import(` or `require(`.
const IMPORT_PREFIX = /(?:\b(?:import|export)\b[^'"`;]*\bfrom\s*|^\s*\}\s*from\s*|^\s*import\s*|\b(?:require|import)\s*\(\s*)$/;

/** The relative module string at `offset` in an import, export, dynamic import or require, as React's importLinks finds it. */
export function relativeImportAt(text: string, offset: number): ImportLink | null {
  const lineStart = text.lastIndexOf("\n", offset - 1) + 1;
  const lineEnd = text.indexOf("\n", offset);
  const line = text.slice(lineStart, lineEnd < 0 ? text.length : lineEnd);
  for (const match of line.matchAll(/(['"`])((?:\.{1,2}\/)[^'"`\n]*)\1/g)) {
    const start = lineStart + (match.index ?? 0);
    const end = start + match[0].length;
    if (offset < start || offset > end) continue;
    if (match[1] === "`" && match[2].includes("${")) return null;
    if (!IMPORT_PREFIX.test(line.slice(0, match.index))) return null;
    return { start, end, specifier: match[2] };
  }
  return null;
}

const SOURCE_EXTENSIONS = [".ts", ".tsx", ".d.ts", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts", ".json", ".vue", ".svelte"];
const INDEX_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs"];
const COMPILED_TO_SOURCE = new Map([
  [".js", [".ts", ".tsx"]],
  [".jsx", [".tsx"]],
  [".mjs", [".mts"]],
  [".cjs", [".cts"]],
]);

const dirname = (path: string) => path.slice(0, Math.max(path.lastIndexOf("/"), 0)) || "/";

export const joinPath = (directory: string, relative: string): string => {
  const parts = directory.split("/");
  for (const segment of relative.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (parts.length > 1) parts.pop();
    } else {
      parts.push(segment);
    }
  }
  return parts.join("/") || "/";
};

export const importCandidates = (fromFile: string, specifier: string): string[] => {
  const base = joinPath(dirname(fromFile), specifier);
  const name = base.slice(base.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 ? name.slice(dot) : "";
  const stem = extension ? base.slice(0, -extension.length) : base;
  return [
    base,
    ...(COMPILED_TO_SOURCE.get(extension) ?? []).map((source) => stem + source),
    ...SOURCE_EXTENSIONS.map((source) => base + source),
    ...INDEX_EXTENSIONS.map((source) => `${base}/index${source}`),
  ];
};

/** The file a relative import names, found by listing directories as TypeScript and bundlers resolve it. */
export async function resolveRelativeImport(fromFile: string, specifier: string, listNames: ListDirectoryNames): Promise<ImportResolution> {
  const listings = new Map<string, Promise<ReadonlyMap<string, boolean> | null>>();
  let failed = false;
  for (const candidate of importCandidates(fromFile, specifier)) {
    const directory = dirname(candidate);
    const parentListing = listings.get(dirname(directory));
    const parentNames = parentListing ? await parentListing : null;
    if (!listings.has(directory) && parentNames && parentNames.get(directory.slice(directory.lastIndexOf("/") + 1)) !== true) continue;
    let listing = listings.get(directory);
    if (!listing) {
      listing = listNames(directory);
      listings.set(directory, listing);
    }
    const names = await listing;
    if (!names) {
      failed = true;
      continue;
    }
    if (names.get(candidate.slice(candidate.lastIndexOf("/") + 1)) === false) return { status: "found", path: candidate };
  }
  return failed ? { status: "failed" } : { status: "missing" };
}
