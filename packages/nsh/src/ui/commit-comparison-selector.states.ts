import type { GitLogEntry } from "@/lib/api/types";

const commit = (letter: string, message: string, author_name: string, date = "2026-09-09T09:22:00Z"): GitLogEntry => ({
  hash: letter.repeat(40),
  message,
  author_name,
  author_email: "",
  date,
  body: "",
  refs: "",
  parents: [],
  filesChanged: 1,
  insertions: 2,
  deletions: 1,
});

export const comparisonCommits = [
  commit("a", "fix: first commit", "Test Author"),
  commit("b", "feat: second commit", "Test Author"),
];

const rtlCommit = commit(
  "c",
  "إصلاح سجل الإيداعات وعرض رسالة طويلة عند المقارنة بين فرعين في المستودع",
  "فريق تطوير واجهة المقارنة وسجل الإيداعات",
  "2026-09-10",
);

export type CommitComparisonFrame = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    commits: readonly GitLogEntry[];
    selectedHash: string | null;
    loading: boolean;
    error: string | null;
    mobile?: boolean;
    tabletLayoutEnabled?: boolean;
    defaultOpen?: boolean;
  };
};

const base = { commits: comparisonCommits, selectedHash: null, loading: false, error: null };
export const commitComparisonSelectorStates = {
  closed: { id: "commit-comparison-selector-closed", width: 320, direction: "ltr", props: base },
  selected: { id: "commit-comparison-selector-selected", width: 320, direction: "ltr", props: { ...base, selectedHash: comparisonCommits[1].hash } },
  narrow: { id: "commit-comparison-selector-narrow", width: 106, direction: "ltr", props: base },
  rtl: {
    id: "commit-comparison-selector-rtl", width: 520, direction: "rtl",
    props: { ...base, commits: [rtlCommit, commit("d", "تحسين عرض نتائج البحث", "مريم", "unknown")], defaultOpen: true },
  },
  results: {
    id: "commit-comparison-selector-results", width: 520, direction: "ltr",
    props: { ...base, selectedHash: comparisonCommits[0].hash, defaultOpen: true },
  },
  loading: {
    id: "commit-comparison-selector-loading", width: 520, direction: "ltr",
    props: { ...base, loading: true, error: "No connection to the repository.", defaultOpen: true },
  },
  error: {
    id: "commit-comparison-selector-error", width: 520, direction: "ltr",
    props: { ...base, error: "The repository could not be reached. Check the connection to the Git server and try again.", defaultOpen: true },
  },
  empty: {
    id: "commit-comparison-selector-empty", width: 520, direction: "ltr",
    props: { ...base, commits: [], defaultOpen: true },
  },
  tablet: {
    id: "commit-comparison-selector-tablet", width: 520, direction: "ltr",
    props: { ...base, mobile: true, tabletLayoutEnabled: true, defaultOpen: true },
  },
  phone: {
    id: "commit-comparison-selector-phone", width: 358, direction: "ltr",
    props: { ...base, mobile: true, tabletLayoutEnabled: false, defaultOpen: true },
  },
} satisfies Record<string, CommitComparisonFrame>;

export const comparisonOverview = [
  commitComparisonSelectorStates.closed,
  commitComparisonSelectorStates.selected,
  commitComparisonSelectorStates.narrow,
  { ...commitComparisonSelectorStates.rtl, id: "commit-comparison-selector-rtl-closed", props: base },
  commitComparisonSelectorStates.results,
];

export const comparisonCaptures = ["loading", "error", "empty", "tablet", "phone", "rtl"] as const;
export type ComparisonCapture = (typeof comparisonCaptures)[number];
