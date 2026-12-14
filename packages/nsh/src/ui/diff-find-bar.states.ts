import type { DiffFindBarProps } from "./diff-find-bar";

type SearchState = Pick<DiffFindBarProps, "query" | "total" | "currentIndex" | "isSearching" | "failedCount" | "focusNonce">;

export type DiffFindBarState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: SearchState;
  canRefocus?: boolean;
};

const matches: SearchState = { query: "needle", total: 5, currentIndex: 2, isSearching: false };
const noMatches: SearchState = { query: "needle", total: 0, currentIndex: -1, isSearching: false };

export const diffFindBarLocale = "fr";

export const diffFindBarStates: readonly DiffFindBarState[] = [
  { id: "diff-find-bar-matches", width: 520, direction: "ltr", props: matches },
  { id: "diff-find-bar-no-matches", width: 520, direction: "ltr", props: noMatches },
  { id: "diff-find-bar-whitespace", width: 520, direction: "ltr", props: { ...noMatches, query: "   " } },
  { id: "diff-find-bar-reading", width: 520, direction: "ltr", props: { ...noMatches, isSearching: true } },
  { id: "diff-find-bar-growing", width: 520, direction: "ltr", props: { ...matches, total: 2, currentIndex: 0, isSearching: true } },
  { id: "diff-find-bar-finished", width: 520, direction: "ltr", props: { ...matches, total: 2, currentIndex: 0, failedCount: 0 } },
  { id: "diff-find-bar-failed", width: 520, direction: "ltr", props: { ...matches, total: 2, currentIndex: 0, failedCount: 3 } },
  {
    id: "diff-find-bar-narrow", width: 330, direction: "ltr",
    props: { ...matches, query: "recherche de la configuration dans tous les fichiers modifiés de ce projet" },
  },
  { id: "diff-find-bar-rtl", width: 520, direction: "rtl", props: { ...matches, query: "تغييرات المشروع", focusNonce: 1 } },
  {
    id: "diff-find-bar-refocus", width: 520, direction: "ltr", canRefocus: true,
    props: { ...matches, total: 1, currentIndex: 0, focusNonce: 0 },
  },
  { id: "diff-find-bar-empty", width: 520, direction: "ltr", props: { ...noMatches, query: "" } },
];
