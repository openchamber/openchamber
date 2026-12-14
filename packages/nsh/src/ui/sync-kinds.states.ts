import type { SyncStatus } from "@/lib/account/storage";

type Namespace = NonNullable<SyncStatus["status"]>["namespaces"][string];

const namespace = (fields: Partial<Namespace>): Namespace => ({
  state: "idle",
  lastSyncedAt: 1,
  pending: 0,
  conflicts: [],
  deferred: [],
  skipped: [],
  rejected: [],
  pendingDeletes: null,
  error: null,
  ...fields,
});

const kinds = (names: string[], disabled: string[] = []): SyncStatus["kinds"] =>
  Object.fromEntries(names.map((name) => [name, { enabled: !disabled.includes(name), secret: name === "secrets" }]));

const ALL = ["profile", "themes", "snippets", "agents", "skills", "mcp", "notes", "plans", "drafts", "secrets"];

export const SYNC_STATUS: SyncStatus = {
  configured: true,
  policy: { accountSync: true, accountSyncSecrets: true },
  kinds: kinds(ALL, ["themes"]),
  status: {
    state: "idle",
    lastSyncedAt: 1,
    namespaces: {
      profile: namespace({}),
      snippets: namespace({ state: "dirty" }),
      agents: namespace({ state: "error", error: { code: "io", message: "The agent file could not be read", at: 1 } }),
      skills: namespace({ state: "needs-confirmation", pendingDeletes: { token: "tok", keys: ["a", "b", "c"] } }),
      mcp: namespace({ state: "blocked-by-policy" }),
      notes: namespace({ state: "retired" }),
      plans: namespace({ state: "conflict", conflicts: [{ key: "plan-1", title: "Move the search index to disk before the release candidate" }] }),
      drafts: namespace({ deferred: [{ key: "d1", title: "Lunch plan", reason: "too-large" }] }),
    },
  },
};

export const SYNC_STATUS_SMALL: SyncStatus = {
  configured: true,
  policy: { accountSync: true, accountSyncSecrets: false },
  kinds: kinds(["profile", "themes"]),
  status: null,
};

export type SyncKindsState = { id: string; width: number; direction: "ltr" | "rtl"; sync: SyncStatus; busy: boolean };

export const syncKindsStates: readonly SyncKindsState[] = [
  { id: "sync-kinds", width: 420, direction: "ltr", sync: SYNC_STATUS, busy: false },
  { id: "sync-kinds-wide", width: 720, direction: "ltr", sync: SYNC_STATUS, busy: false },
  { id: "sync-kinds-busy", width: 420, direction: "ltr", sync: SYNC_STATUS_SMALL, busy: true },
  { id: "sync-kinds-rtl", width: 420, direction: "rtl", sync: SYNC_STATUS_SMALL, busy: false },
];
