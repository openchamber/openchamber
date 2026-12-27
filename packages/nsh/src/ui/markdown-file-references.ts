import { cleanup, platform } from "nsh";
import type { Modifiers } from "nsh";

import { BLOCK_PATH_TOKEN_RE, localPathFromFileUrl, normalizeReferencePath, parseFileReference } from "@/components/chat/fileReferenceParser";
import { isFilePathWithinDirectory, toAbsoluteFilePath } from "@/lib/path-utils";

import { captureRuntimeInstance } from "../state/runtime-switch";

type ReferenceSource = "path" | "href";
type ReferencePurpose = "probe" | "click";
type Location = { path: string; line?: number; column?: number };

type MarkdownFileOptions = {
  directory: string;
  isCurrent: () => boolean;
  // The workspace owns upstream keys for node and isolated-space paths.
  routePath: (path: string) => string;
  checkFile: (path: string, directory: string) => Promise<"exists" | "missing" | "failed">;
  findUniqueByName: (name: string, directory: string) => Promise<string | null>;
  openFile: (directory: string, location: Location, external: boolean) => void;
};

const SPECIAL_NAMES = new Set(["dockerfile", "makefile", "readme", "license", ".env", ".gitignore", ".npmrc"]);
const SCHEME = /^[A-Za-z][A-Za-z\d+.-]*:/;
const DRIVE = /^[A-Za-z]:[\\/]/;
const MAX_CONFIRMATIONS = 80;
const MAX_CODE_LENGTH = 200_000;

const networkServer = (path: string) => /^\/{2,}(?!\/)(?!wsl(?:\$|\.localhost)(?:\/(?![/.])|$))([^/]+)/i.exec(normalizeReferencePath(path))?.[1]?.toLowerCase();

export const isForeignNetworkPath = (path: string, directory: string): boolean => {
  const server = networkServer(path);
  return server !== undefined && (server === "?" || server === "." || server !== networkServer(directory));
};

function referencePath(raw: string, purpose: ReferencePurpose, source: ReferenceSource) {
  const isFileUrl = /^\s*file:/i.test(raw);
  const candidate = isFileUrl ? localPathFromFileUrl(raw) : raw;
  if (!candidate) return null;
  const reference = parseFileReference(candidate);
  if (!reference) return null;
  const explicit = source === "href" && !isFileUrl;
  let path = reference.path;
  if (explicit) {
    try { path = decodeURIComponent(path); } catch { /* A literal percent is valid in a path. */ }
    if (/^[\\/]{2}/.test(path) || (SCHEME.test(path) && !DRIVE.test(path))) return null;
  } else {
    if (path.startsWith("--") || path.includes("://") || /[<>]|\s{2,}/.test(path)) return null;
    if (purpose === "probe" && path.includes("@") && !path.includes("/")) return null;
  }
  const name = normalizeReferencePath(path).split("/").filter(Boolean).at(-1) ?? "";
  const extension = purpose === "click" ? /\.[A-Za-z0-9_-]{1,16}$/ : /\.[A-Za-z][A-Za-z0-9_-]{0,15}$/;
  if (!name || name === "." || name === ".." || name.endsWith(".")) return null;
  if (!SPECIAL_NAMES.has(name.toLowerCase()) && !name.startsWith(".") && !extension.test(name)) return null;
  return { ...reference, path, explicit };
}

/** React's activateMarkdownFile: Command on Apple platforms, Control elsewhere, opens a file in the system. */
export const opensExternally = (modifiers: Modifiers): boolean =>
  platform.os === "macos" || platform.os === "ios" ? modifiers.platform : modifiers.control;

// Wired: markdown-renderer-impl.tsx makes it per directory from the host's `fileReaders` and gives it to
// TextView's link presses (`openLink`) and inline code (with the engine patch
// `patches/nsh/text-view-inline-code-press.patch`: `confirmInlineCodes` picks the document's code that names a
// file, which TextView then draws and reports as a link, `openCode` opens it), its code blocks (with
// `patches/nsh/text-view-code-block-links.patch` on top: `confirmCode` gives each block's confirmed path
// tokens, which TextView underlines over its own highlighting and reports through `onCodePress`, so
// `openCode` opens them), and, through MarkdownFileReferencesContext, to MarkdownLink, MarkdownInlineCode
// and MarkdownCode, whose presses pass the open-externally modifier. The renderer keeps TextView's code
// blocks rather than drawing MarkdownCode through `renderCodeBlock`: NSH has no highlighter on the JS side
// to fill MarkdownCode's `highlightedLines`, so that would drop the highlighting. Left: an engine without
// those patches leaves inline code and code block paths unpressable.
export function createMarkdownFileReferences(options: MarkdownFileOptions) {
  const { directory } = options;
  const sameRuntime = captureRuntimeInstance();
  let disposed = false;
  const current = () => !disposed && options.isCurrent() && sameRuntime();
  const confirmations = new Map<string, Promise<string | null>>();
  cleanup(() => {
    disposed = true;
    confirmations.clear();
  });

  const resolve = (raw: string, purpose: ReferencePurpose, source: ReferenceSource) => {
    if (!directory || !current()) return null;
    const reference = referencePath(raw, purpose, source);
    if (!reference) return null;
    const absolute = toAbsoluteFilePath(directory, reference.path, { preserveWhitespace: reference.explicit });
    if (isForeignNetworkPath(absolute, directory)) return null;
    return { ...reference, resolvedPath: options.routePath(absolute) };
  };

  const confirm = (raw: string, source: ReferenceSource = "path"): Promise<string | null> => {
    const reference = resolve(raw, "probe", source);
    if (!reference?.resolvedPath) return Promise.resolve(null);
    const key = `${source}:${raw}`;
    const previous = confirmations.get(key);
    if (previous) return previous;
    if (confirmations.size >= MAX_CONFIRMATIONS) return Promise.resolve(null);
    const check = async () => {
      const path = reference.resolvedPath;
      if (!isFilePathWithinDirectory(path, directory)) return path;
      const existence = await options.checkFile(path, directory);
      if (!current() || existence === "failed") return null;
      if (existence === "exists") return path;
      if (/[\\/]/.test(reference.path)) return null;
      return options.findUniqueByName(reference.path, directory);
    };
    const result = check().then((path) => current() ? path : null, () => null);
    confirmations.set(key, result);
    return result;
  };

  const open = (raw: string, confirmedPath?: string | null, external = false, source: ReferenceSource = "path"): boolean => {
    const reference = resolve(raw, "click", source);
    const path = confirmedPath ?? reference?.resolvedPath;
    if (!reference || !path) return false;
    const position = reference.line ? { line: reference.line, column: reference.column ?? 1 } : {};
    options.openFile(directory, { path, ...position }, external);
    return true;
  };

  const confirmCode = async (code: string, limit: number) => {
    if (code.length > MAX_CODE_LENGTH || limit < 1 || !current()) return [];
    const candidates = Array.from(code.matchAll(BLOCK_PATH_TOKEN_RE))
      .filter(([raw]) => resolve(raw, "probe", "path") !== null)
      .slice(0, Math.min(limit, MAX_CONFIRMATIONS));
    const confirmed = await Promise.all(candidates.map(async (match) => {
      const raw = match[0];
      const path = await confirm(raw);
      return path ? { start: match.index, end: match.index + raw.length, raw, path } : null;
    }));
    return current() ? confirmed.filter((match) => match !== null) : [];
  };

  // A link the native text view reports: a workspace file opens in the app, or in the system
  // with the platform's open-externally modifier, as React's activateMarkdownHref decides. Only a
  // confirmed path opens (React's useConfirmedInlineFile on the href); an unconfirmed href goes to
  // `unconfirmed`, never to a guessed path.
  const openLink = (event: { url: string; modifiers: Modifiers }, unconfirmed: () => void): boolean => {
    if (event.url.startsWith("#") || !resolve(event.url, "click", "href")) return false;
    const external = opensExternally(event.modifiers);
    void confirm(event.url, "href").then((path) => {
      // The document closed or changed while confirming: its link does nothing, as React drops it.
      if (!current()) return;
      if (!path || !open(event.url, path, external, "href")) unconfirmed();
    });
    return true;
  };

  // React's useConfirmedInlineFile over a document's inline code: the code that names a file, which
  // the native text view makes pressable. Bounded as `confirm` is: at most MAX_CONFIRMATIONS probes,
  // each confirmed once.
  const confirmInlineCodes = async (codes: readonly string[]): Promise<string[]> => {
    if (!current()) return [];
    const candidates = codes.filter((raw) => resolve(raw, "probe", "path") !== null).slice(0, MAX_CONFIRMATIONS);
    const confirmed = await Promise.all(candidates.map(async (raw) => ((await confirm(raw)) ? raw : null)));
    return current() ? confirmed.filter((raw) => raw !== null) : [];
  };

  // Inline code the native text view reports (`onCodePress`), one confirmed above: React's
  // MarkdownInlineCode opens its confirmed path, in the system with the open-externally modifier.
  const openCode = (event: { code: string; modifiers: Modifiers }): boolean => {
    const raw = event.code;
    if (!resolve(raw, "click", "path")) return false;
    const external = opensExternally(event.modifiers);
    void confirm(raw).then((path) => {
      if (current() && path) open(raw, path, external);
    });
    return true;
  };

  return { resolve, confirm, open, openLink, openCode, confirmInlineCodes, confirmCode };
}
