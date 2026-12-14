import type { TrackerItemSummary, TrackerWorkflowState } from "@/lib/api/types";

export const statusStates: TrackerWorkflowState[] = [
  { id: "s-canceled", name: "Canceled", category: "canceled", position: 0 },
  { id: "s-review", name: "In Review", category: "in-progress", position: 2 },
  { id: "s-done", name: "Done", category: "done", position: 0 },
  { id: "s-other", name: "Custom", category: null, position: 0 },
  { id: "s-progress", name: "In Progress", category: "in-progress", position: 1 },
  { id: "s-todo", name: "Todo", category: "todo", position: 0 },
  { id: "s-backlog", name: "Backlog", category: "backlog", position: 0 },
  { id: "s-triage", name: "Triage", category: "triage", position: 0 },
  { id: "s-beta", name: "Beta", category: "in-progress", position: 1 },
];

export const statusOrder = ["s-triage", "s-backlog", "s-todo", "s-beta", "s-progress", "s-review", "s-done", "s-canceled", "s-other"];
export const jiraSite = "https://b.example.com";

const issue: TrackerItemSummary = {
  provider: "linear", id: "uuid-1", identifier: "ENG-12", title: "Broken login",
  url: "https://linear.app/openchamber/issue/ENG-12",
  state: { id: "s-progress", name: "In Progress", category: "in-progress" },
  container: { id: "team-eng", key: "ENG", name: "Engineering" },
};

type FixtureState = {
  id: string;
  item: TrackerItemSummary;
  width: number;
  direction: "ltr" | "rtl";
  outcome?: "no-api" | "empty" | "unavailable" | "loading" | "writing" | "refused" | "throws";
};
const sample = (id: string, item: Partial<TrackerItemSummary> = {}, options: Partial<Omit<FixtureState, "item" | "id">> = {}): FixtureState => ({
  id, item: { ...issue, ...item }, width: 280, direction: "ltr", ...options,
});

export const trackerStatusFixtures: readonly FixtureState[] = [
  sample("tracker-linear"),
  sample("tracker-jira", { provider: "ext-jira", instance: jiraSite }),
  sample("tracker-unscoped", { provider: "ext-jira" }),
  sample("tracker-readonly", { provider: "read-only" }),
  sample("tracker-no-api", {}, { outcome: "no-api" }),
  sample("tracker-empty-states", {}, { outcome: "empty" }),
  sample("tracker-disconnected", {}, { outcome: "unavailable" }),
  sample("tracker-loading", {}, { outcome: "loading" }),
  sample("tracker-writing", {}, { outcome: "writing" }),
  sample("tracker-refused", {}, { outcome: "refused" }),
  sample("tracker-error", {}, { outcome: "throws" }),
  sample("tracker-no-container", { container: null }),
  sample("tracker-no-id", { state: { id: null, name: "Incoming", category: "triage" } }),
  sample("tracker-no-status", { state: null }),
  sample("tracker-long", { state: { id: "s-canceled", name: "Closed after the final review and release approval", category: "canceled" } }, { width: 200 }),
  sample("tracker-rtl", { state: { id: "s-done", name: "اكتملت مراجعة خطة الإصدار", category: "done" } }, { direction: "rtl", width: 200 }),
];
