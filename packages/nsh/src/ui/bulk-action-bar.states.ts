import type { BulkActionBarProps } from "./bulk-action-bar";

type DisplayProps = Pick<BulkActionBarProps,
  "selectedCount" | "scopeKey" | "scopeFolders" | "archivedBucket" | "canFileSelection" |
  "canRemoveFromFolder" | "showMarkDone" | "canMarkDone">;
type BulkActionBarState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: DisplayProps;
  unavailableKey?: "sessions.sidebar.machines.reach.unreachable";
};

const active: DisplayProps = {
  selectedCount: 3,
  scopeKey: "project-a",
  scopeFolders: [
    { id: "inbox", name: "Inbox", sessionIds: [], createdAt: 0 },
    { id: "review", name: "Review", sessionIds: ["session-a"], createdAt: 0 },
  ],
  archivedBucket: false,
  canFileSelection: true,
  canRemoveFromFolder: true,
  showMarkDone: true,
  canMarkDone: true,
};

const unavailableKey = "sessions.sidebar.machines.reach.unreachable";
const state = (name: string, props: Partial<DisplayProps> = {}, width = 340, direction: "ltr" | "rtl" = "ltr"): BulkActionBarState => ({
  id: `bulk-action-bar-${name}`,
  width,
  direction,
  props: { ...active, ...props },
});
const rtl = state("rtl", {
  scopeFolders: [
    { id: "mixed", name: "مراجعة OpenChamber", sessionIds: [], createdAt: 0 },
    { id: "long", name: "Release coordination and deferred follow-ups", sessionIds: [], createdAt: 0 },
  ],
  showMarkDone: false,
  canRemoveFromFolder: false,
}, 340, "rtl");

export const bulkActionBarStates = [
  state("base"),
  state("empty-folders", { scopeFolders: [], canRemoveFromFolder: false }),
  state("no-selection", { selectedCount: 0, canMarkDone: false }),
  state("no-scope", { scopeKey: null, showMarkDone: false }),
  state("cannot-file", { canFileSelection: false }),
  state("archived", { archivedBucket: true, showMarkDone: false }),
  state("archived-empty", { archivedBucket: true, showMarkDone: false, selectedCount: 0 }),
  { ...state("unavailable", { canMarkDone: false }, 410), unavailableKey },
  { ...state("archived-unavailable", { archivedBucket: true, showMarkDone: false }, 410), unavailableKey },
  state("narrow", { selectedCount: 123456 }, 224),
  rtl,
] as const;

export const bulkActionBarPreviews = {
  filled: state("open"),
  empty: state("open-empty", { scopeFolders: [], canRemoveFromFolder: false }),
  rtl: { ...rtl, id: "bulk-action-bar-open-rtl" },
};
