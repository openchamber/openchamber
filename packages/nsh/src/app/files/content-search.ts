import { cleanup, effect, signal, untracked } from "nsh";
import type { Accessor } from "nsh";

import type { FileContentSearchState } from "@/components/views/files/useFileContentSearch";
import type { FilesAPI } from "@/lib/api/files-api";

const FILE_CONTENT_SEARCH_LIMIT = 200;
const IDLE: FileContentSearchState = { status: "idle" };
const SEARCHING: FileContentSearchState = { status: "searching" };

export type FileContentSearchOptions = {
  searchContents: Accessor<FilesAPI["searchContents"] | undefined>;
  directory: Accessor<string>;
  query: Accessor<string>;
  regex: Accessor<boolean>;
  includeHidden: Accessor<boolean>;
  respectGitignore: Accessor<boolean>;
  active: Accessor<boolean>;
};

export function createFileContentSearch(options: FileContentSearchOptions): Accessor<FileContentSearchState> {
  const answer = signal<{ directory: string; state: FileContentSearchState }>({ directory: untracked(options.directory), state: IDLE });
  const searching = () => options.active() && Boolean(options.searchContents()) && Boolean(options.directory()) && Boolean(options.query().trim());

  effect(() => {
    const directory = options.directory();
    const searchContents = options.searchContents();
    if (!searching() || !searchContents) {
      answer.set({ directory, state: IDLE });
      return;
    }
    const query = options.query();
    const regex = options.regex();
    const includeHidden = options.includeHidden();
    const respectGitignore = options.respectGitignore();
    const abort = new AbortController();
    let cancelled = false;
    answer.set({ directory, state: SEARCHING });
    const run = async () => {
      try {
        const outcome = await searchContents({ directory, query, regex, limit: FILE_CONTENT_SEARCH_LIMIT, includeHidden, respectGitignore, signal: abort.signal });
        if (cancelled) return;
        answer.set({
          directory,
          state: outcome.status === "ok" ? { status: "results", directory, matches: outcome.matches, stopped: outcome.stopped } : outcome,
        });
      } catch (error) {
        if (cancelled) return;
        answer.set({ directory, state: { status: "failed", message: error instanceof Error ? error.message : String(error) } });
      }
    };
    void run();
    cleanup(() => {
      cancelled = true;
      abort.abort();
    });
  });

  return () => {
    const current = answer();
    if (current.directory !== options.directory()) return searching() ? SEARCHING : IDLE;
    return current.state;
  };
}
