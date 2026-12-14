import type { TrackerItemSummary } from "@/lib/trackers/types";

export type TrackerItemMetaState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  issue: TrackerItemSummary;
  parent: TrackerItemSummary | null;
  assignee: string | null | undefined;
  updated: string | null;
  labels: { name: string; color: string | null }[];
  capabilities: { priority: boolean; fields: boolean };
  openable?: boolean;
};

export type RelatedTrackerItemState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  issue: TrackerItemSummary;
  showAssignee: boolean;
  openable?: boolean;
};

const ISSUE: TrackerItemSummary = {
  provider: "acme-tickets",
  id: "ACME-1",
  identifier: "ACME-1",
  title: "Plan the sprint",
  url: "https://tickets.example.com/t/ACME-1",
  state: { id: "s-1", name: "Open", category: "todo" },
  priority: "high",
  container: { id: "p-1", key: "ACME", name: "Acme" },
  fields: [
    { id: "customfield_10016", label: "Story points", value: "5" },
    { id: "duedate", label: "Due date", value: "2026-12-01" },
  ],
};

const PARENT: TrackerItemSummary = {
  provider: "linear",
  id: "ENG-40",
  identifier: "ENG-40",
  title: "Ship the tracker preview with every field the provider reports, including the long custom ones",
  url: "https://linear.app/acme/issue/ENG-40",
  state: { id: "s-2", name: "In Progress", category: "in-progress" },
  assignee: { name: "Lin Chen", avatarUrl: null },
};

const LINEAR_ISSUE: TrackerItemSummary = {
  ...ISSUE,
  provider: "linear",
  id: "ENG-41",
  identifier: "ENG-41",
  priority: "urgent",
  container: { id: "t-1", key: "ENG", name: "Engineering" },
};

const LABELS = [
  { name: "bug", color: "#d73a4a" },
  { name: "needs triage", color: null },
];

const ALL = { priority: true, fields: true };
const EMPTY = { ...ISSUE, container: null, fields: [], priority: null };
const BASE: Omit<TrackerItemMetaState, "id" | "issue"> = {
  width: 420, direction: "ltr", parent: null, assignee: null, updated: null, labels: [], capabilities: ALL,
};
const FULL = {
  ...BASE, issue: LINEAR_ISSUE, parent: PARENT, assignee: "Ada Lovelace",
  updated: "2 hours ago", labels: LABELS, openable: true,
};

export const trackerItemMetaStates: readonly TrackerItemMetaState[] = [
  { ...FULL, id: "tracker-item-meta-full" },
  { ...BASE, id: "tracker-item-meta-fields", issue: ISSUE },
  { ...BASE, id: "tracker-item-meta-no-fields", issue: ISSUE, capabilities: { priority: true, fields: false } },
  { ...BASE, id: "tracker-item-meta-missing-fields", issue: { ...ISSUE, fields: undefined } },
  { ...BASE, id: "tracker-item-meta-empty-fields", issue: { ...ISSUE, fields: [] } },
  { ...BASE, id: "tracker-item-meta-no-priority", issue: ISSUE, assignee: "Grace Hopper", capabilities: { priority: false, fields: false } },
  { ...BASE, id: "tracker-item-meta-parent-static", issue: { ...EMPTY, priority: "medium" }, parent: { ...PARENT, state: { id: "s-3", name: "Done", category: "done" } } },
  { ...BASE, id: "tracker-item-meta-empty", issue: { ...EMPTY, priority: "none" }, assignee: undefined },
  { ...FULL, id: "tracker-item-meta-narrow", width: 220, issue: {
    ...LINEAR_ISSUE, priority: "low",
    fields: [{ id: "note", label: "Release readiness", value: "Confirm the signed builds and publish the release notes" }],
  } },
  { ...FULL, id: "tracker-item-meta-rtl", direction: "rtl", issue: {
    ...LINEAR_ISSUE, fields: [{ id: "note", label: "تاريخ الإصدار", value: "Build 2026.12" }],
  }, parent: { ...PARENT, title: "متابعة إصدار المشروع" } },
];

export const trackerItemMetaColumns = [trackerItemMetaStates.slice(0, 8), trackerItemMetaStates.slice(8)] as const;

export const relatedTrackerItemStates: readonly RelatedTrackerItemState[] = [
  { id: "tracker-item-meta-related-assignee", width: 420, direction: "ltr", issue: {
    ...PARENT, title: "Update the tracker guide", state: { id: "s-4", name: "Canceled", category: "canceled" },
  }, showAssignee: true, openable: true },
  { id: "tracker-item-meta-related-no-assignee", width: 420, direction: "ltr", issue: {
    ...ISSUE, state: null, assignee: { name: null, avatarUrl: null },
  }, showAssignee: true },
];
