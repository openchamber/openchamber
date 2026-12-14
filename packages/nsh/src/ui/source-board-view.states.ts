import type { ProjectEntry, TrackerDescriptor, TrackerItem } from "@/lib/api/types";

export const workspace: ProjectEntry = { id: "source-board-fixture", path: "/workspace/source-board" };
export const siteA = "https://a.example.test";
export const siteB = "https://b.example.test";
export const tracker = "ext-jira";
export const issue = "PROJ-7";
export const issueLink = `${siteB}/browse/${issue}`;
export const wrongSiteTitle = "Site A issue";
export const disconnectedMessage = `Jira has no usable account on ${siteB}`;
export const descriptor: TrackerDescriptor = {
  id: tracker, name: "Jira", authMethods: ["token"],
  capabilities: {
    multipleAccounts: true, stateUpdate: false, children: false, labels: false, priority: false, fields: false,
    filters: { people: false, priority: false, saved: false }, projectMapping: false, sessionComments: false, comments: false, hostAccess: false,
  },
  stateFilters: ["open", "all"], urlPatterns: [{ host: "b.example.test", path: "^/browse/([A-Z]+-\\d+)$" }], identifierPattern: "^[A-Z]+-\\d+$",
};
export const fixtureItem: TrackerItem = {
  provider: tracker, instance: siteA, id: "a-7", identifier: issue, title: wrongSiteTitle, url: `${siteA}/browse/${issue}`,
  state: { id: "open", name: "Open", category: "todo" },
};

type State = {
  id: string; width: number; dir: "ltr" | "rtl"; mobile: boolean; open: boolean;
  source: "empty" | "no-source" | "pending" | "failed" | "tracker" | "tracker-pending" | "cross-site";
  item: boolean;
};
const state = (id: string, changes: Partial<State> = {}): State => ({
  id: `source-board-view-${id}`, width: 1040, dir: "ltr", mobile: false, open: true, source: "empty", item: false, ...changes,
});
export const sourceBoardViewStates = [
  state("base"), state("closed", { open: false }), state("no-source", { source: "no-source" }),
  state("loading", { source: "pending" }), state("error", { source: "failed" }), state("tracker-loading", { source: "tracker-pending" }),
  state("split", { source: "tracker", item: true }), state("split-empty", { source: "tracker" }),
  state("narrow", { source: "tracker", width: 760, item: true }), state("rtl", { source: "tracker", dir: "rtl", item: true }),
  state("mobile", { source: "tracker", mobile: true, width: 390, item: true }),
  state("mobile-empty", { mobile: true, width: 390 }),
  state("cross-site", { source: "cross-site", mobile: true, width: 390 }),
];
export const sourceBoardViewState = (id: string) => sourceBoardViewStates.find((entry) => entry.id === id) ?? sourceBoardViewStates[0];
