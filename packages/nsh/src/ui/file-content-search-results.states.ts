import type { FileContentSearchState } from "@/components/views/files/useFileContentSearch";
import type { FileContentSearchMatch } from "@/lib/api/types";

export type FileContentSearchResultsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  state: FileContentSearchState;
  activeMatchKey: string | null;
};

const match = (relativePath: string, line: number, text: string, ranges: [number, number][], cutStart = false): FileContentSearchMatch => ({
  path: `/repo/${relativePath}`,
  relativePath,
  line,
  column: (ranges[0]?.[0] ?? 0) + 1,
  text,
  ranges,
  cutStart,
});

export const fixtureMatchKey = (entry: FileContentSearchMatch) => `${entry.path}:${entry.line}:${entry.column}`;

const matches: FileContentSearchMatch[] = [
  match("packages/ui/src/components/views/files/FileContentSearchResults.tsx", 12, "type Props = { state: FileContentSearchState };", [[22, 44]]),
  match("README.md", 3, "Search agents across every session", [[7, 13]]),
  match("README.md", 7, "agents keep their context", [[0, 6]], true),
];

const results = (stopped: "limit" | "deadline" | null): FileContentSearchState => ({ status: "results", directory: "/repo", matches, stopped });

export const fileContentSearchResultsStates: readonly FileContentSearchResultsState[] = [
  { id: "file-content-search-results-idle", width: 320, direction: "ltr", state: { status: "idle" }, activeMatchKey: null },
  { id: "file-content-search-results-searching", width: 320, direction: "ltr", state: { status: "searching" }, activeMatchKey: null },
  { id: "file-content-search-results-unavailable", width: 320, direction: "ltr", state: { status: "unavailable" }, activeMatchKey: null },
  { id: "file-content-search-results-invalid", width: 320, direction: "ltr", state: { status: "invalid-pattern", message: "regex parse error: unclosed group (at position 7)" }, activeMatchKey: null },
  { id: "file-content-search-results-failed", width: 320, direction: "ltr", state: { status: "failed", message: "ripgrep exited with status 2 after reading a file it could not decode" }, activeMatchKey: null },
  { id: "file-content-search-results-empty", width: 320, direction: "ltr", state: { status: "results", directory: "/repo", matches: [], stopped: null }, activeMatchKey: null },
  { id: "file-content-search-results-deadline-empty", width: 320, direction: "ltr", state: { status: "results", directory: "/repo", matches: [], stopped: "deadline" }, activeMatchKey: null },
  { id: "file-content-search-results-matches", width: 320, direction: "ltr", state: results(null), activeMatchKey: fixtureMatchKey(matches[2]) },
  { id: "file-content-search-results-limit", width: 320, direction: "ltr", state: results("limit"), activeMatchKey: null },
  { id: "file-content-search-results-deadline", width: 320, direction: "ltr", state: results("deadline"), activeMatchKey: null },
  { id: "file-content-search-results-narrow", width: 180, direction: "ltr", state: results(null), activeMatchKey: null },
  { id: "file-content-search-results-rtl", width: 320, direction: "rtl", state: results("limit"), activeMatchKey: null },
];

export const resultRowIds = (entry: FileContentSearchResultsState): string[] => {
  const { id, state } = entry;
  if (state.status === "idle") return [];
  if (state.status === "searching") return [`${id}-searching`];
  if (state.status === "unavailable") return [`${id}-unavailable`];
  if (state.status === "invalid-pattern") return [`${id}-invalid-pattern`];
  if (state.status === "failed") return [`${id}-failed`];
  if (state.matches.length === 0) return [state.stopped === "deadline" ? `${id}-deadline` : `${id}-empty`];
  return [
    ...state.matches.map((_, index) => `${id}-match-${index}`),
    ...(state.stopped === "limit" ? [`${id}-limit`] : state.stopped === "deadline" ? [`${id}-deadline`] : []),
  ];
};
