import { cleanup, effect, signal, untracked } from "nsh";
import type { EditorFoldRange } from "nsh/base";

const PARSE_DELAY_MS = 150;
const MAX_PARSED_CHARS = 1_000_000;

type ScopeParser = Awaited<ReturnType<typeof import("./scope-parser").createScopeParser>>;

export function createStickyScopes(options: { path: () => string | null; text: () => string }) {
  const read = signal<{ path: string; scopes: EditorFoldRange[] } | null>(null);
  let parser: { path: string; ready: Promise<ScopeParser> } | null = null;
  let stop: (() => void) | undefined;
  cleanup(() => stop?.());

  const parserOf = (path: string) => {
    if (parser?.path !== path) {
      parser = { path, ready: import("./scope-parser").then(({ createScopeParser }) => createScopeParser(path)) };
    }
    return parser.ready;
  };

  effect(() => {
    const path = options.path();
    const text = options.text();
    stop?.();
    stop = undefined;
    if (!path || text.length > MAX_PARSED_CHARS) {
      parser = null;
      read.set(null);
      return;
    }
    const known = untracked(read)?.path === path;
    if (!known) read.set(null);
    let stopped = false;
    let stopParsing: (() => void) | undefined;
    const timer = setTimeout(() => {
      parserOf(path).then((parse) => {
        if (stopped) return;
        stopParsing = parse(text.replace(/\r\n?/g, "\n"), (scopes) => read.set({ path, scopes }));
      }).catch((error) => {
        if (parser?.path === path) parser = null;
        console.warn("[files] Could not load the parser for the file's functions", error);
      });
    }, known ? PARSE_DELAY_MS : 0);
    stop = () => {
      stopped = true;
      clearTimeout(timer);
      stopParsing?.();
    };
  });

  return () => read()?.scopes;
}
