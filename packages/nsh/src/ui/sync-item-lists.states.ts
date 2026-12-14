import type { SyncItemListsProps } from "./sync-item-lists";

export type SyncItemListsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<SyncItemListsProps, "deferred" | "skipped">;
  open?: boolean;
};

const deferred: SyncItemListsProps["deferred"] = [
  { key: "lazy-item", title: "Hidden lazy item", reason: "LaZy" },
  { key: "machine", title: "Local tool", reason: "MACHINE-BOUND credential" },
  { key: "secret", title: "Private tool", reason: "Secret is locked" },
  { key: "credential", reason: "Missing CREDENTIAL" },
  { key: "project", title: "", reason: "Project unavailable" },
  { key: "storage", title: "Notes", reason: "Personal storage" },
  { key: "store", title: "Saved views", reason: "Store holding these items" },
  { key: "other", title: "Offline task", reason: "Pending application" },
];

const skipped: SyncItemListsProps["skipped"] = [
  { key: "large", title: "Recording", reason: "too-large" },
  { key: "quota", title: "Archive", reason: "quota" },
  { key: "local-profile", title: "", reason: "device-specific" },
];

export const syncItemListsStates: readonly SyncItemListsState[] = [
  { id: "sync-item-lists-mixed", width: 360, direction: "ltr", props: { deferred, skipped } },
  { id: "sync-item-lists-open", width: 360, direction: "ltr", open: true, props: { deferred, skipped } },
  { id: "sync-item-lists-empty", width: 360, direction: "ltr", props: { deferred: [], skipped: [] } },
  { id: "sync-item-lists-lazy", width: 360, direction: "ltr", props: { deferred: deferred.slice(0, 1), skipped: [] } },
  { id: "sync-item-lists-waiting", width: 360, direction: "ltr", props: { deferred, skipped: [] } },
  { id: "sync-item-lists-skipped", width: 360, direction: "ltr", props: { deferred: deferred.slice(0, 1), skipped } },
  {
    id: "sync-item-lists-narrow",
    width: 240,
    direction: "ltr",
    open: true,
    props: {
      deferred: [],
      skipped: [{ key: "march-report", title: "Зведений звіт про зміни в налаштуваннях за березень", reason: "too-large" }],
    },
  },
  {
    id: "sync-item-lists-rtl",
    width: 360,
    direction: "rtl",
    open: true,
    props: { deferred: [{ key: "workspace", title: "إعدادات مساحة العمل", reason: "Project unavailable" }], skipped: [] },
  },
];
