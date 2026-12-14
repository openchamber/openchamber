import type { MultiRunSummary } from "@/lib/multirun/runs";

export type RunSidebarRowState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  run: MultiRunSummary;
  depth: number;
  detailed: boolean;
  mixed: boolean;
  projectLabel: string | null;
  alwaysShowActions: boolean;
};

const runOf = (key: string, title: string, providerIDs: string[]): MultiRunSummary => ({
  key,
  title,
  groupSlug: key,
  lanes: [],
  fusions: [],
  memberIds: [],
  providerIDs,
  variants: [],
  createdAt: 1_760_000_000_000,
  lastActivity: 1_760_000_100_000,
});

export const runSidebarRowStates: readonly RunSidebarRowState[] = [
  { id: "run-sidebar-row-compact", width: 300, direction: "ltr", run: runOf("run-a", "Compare login fixes", ["anthropic", "openai"]), depth: 0, detailed: false, mixed: false, projectLabel: null, alwaysShowActions: false },
  { id: "run-sidebar-row-actions", width: 300, direction: "ltr", run: runOf("run-b", "Refactor the sync layer", ["anthropic", "openai", "google"]), depth: 1, detailed: false, mixed: false, projectLabel: null, alwaysShowActions: true },
  { id: "run-sidebar-row-detailed", width: 300, direction: "ltr", run: runOf("run-c", "Try three caching strategies", ["anthropic"]), depth: 0, detailed: true, mixed: true, projectLabel: "openchamber", alwaysShowActions: false },
  {
    id: "run-sidebar-row-long",
    width: 200,
    direction: "ltr",
    run: runOf("run-d", "A run title long enough to be cut at the end of the row", ["anthropic", "openai", "google", "mistral", "groq"]),
    depth: 2,
    detailed: false,
    mixed: false,
    projectLabel: null,
    alwaysShowActions: false,
  },
  { id: "run-sidebar-row-rtl", width: 300, direction: "rtl", run: runOf("run-e", "مقارنة إصلاحات تسجيل الدخول", ["anthropic", "openai"]), depth: 0, detailed: false, mixed: false, projectLabel: null, alwaysShowActions: true },
];
