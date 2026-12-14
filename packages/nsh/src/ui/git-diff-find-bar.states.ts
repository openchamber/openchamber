import type { UseDiffFindResult } from "@/components/views/diffFind/useDiffFind";

type FindState = Pick<UseDiffFindResult, "isOpen" | "query" | "matches" | "currentIndex" | "isSearching" | "failedCount">;
type FindCallbacks = Pick<UseDiffFindResult, "open" | "close" | "setQuery" | "next" | "previous" | "openWithQuery">;

export type GitDiffFindBarState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  hasTrigger?: boolean;
  props: {
    find: FindState;
    focusNonce: number;
  };
};

export const gitDiffFindBarLocale = "fr";
export const gitDiffFindBarFrameHeight = 68;
export const gitDiffFindBarButtons = ["previous", "next", "close"] as const;

const empty: FindState = {
  isOpen: true,
  query: "",
  matches: [],
  currentIndex: 0,
  isSearching: false,
  failedCount: 0,
};

const matches: UseDiffFindResult["matches"] = Array.from({ length: 5 }, (_, index) => ({
  filePath: "src/changes.ts",
  side: "additions",
  lineNumber: index + 1,
  spanStart: 2,
  spanLength: 6,
}));

function state(
  name: string,
  find: Partial<FindState>,
  frame: Partial<Pick<GitDiffFindBarState, "width" | "direction" | "hasTrigger">> = {},
): GitDiffFindBarState {
  return {
    id: `git-diff-find-bar-${name}`,
    width: 540,
    direction: "ltr",
    ...frame,
    props: { find: { ...empty, ...find }, focusNonce: 0 },
  };
}

export const gitDiffFindBarStates: readonly GitDiffFindBarState[] = [
  state("closed", { isOpen: false, query: "needle" }, { width: 680, hasTrigger: true }),
  state("empty", {}),
  state("whitespace", { query: "   " }),
  state("no-matches", { query: "absent" }),
  state("loading", { query: "needle", isSearching: true }),
  state("partial", { query: "needle", matches: matches.slice(0, 2), isSearching: true }),
  state("failed", { query: "absent", failedCount: 3 }),
  state("narrow", {
    query: "needle in a long path: src/components/views/git/UnifiedWorkingChangesBody.tsx",
    matches,
    failedCount: 12,
  }, { width: 360 }),
  state("rtl", { query: "التغييرات", matches, currentIndex: 1 }, { direction: "rtl" }),
  state("base", { query: "needle", matches, currentIndex: 2 }, { width: 680, hasTrigger: true }),
];

export function fixtureDiffFind(find: FindState, callbacks: FindCallbacks): UseDiffFindResult {
  return { ...find, ...callbacks, currentMatch: find.matches[find.currentIndex] ?? null };
}
