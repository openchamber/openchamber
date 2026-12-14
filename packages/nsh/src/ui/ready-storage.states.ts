import type { AccountKeys, SyncSnapshot, SyncStatus } from "@/lib/account/storage";

type Namespace = SyncSnapshot["namespaces"][string];
const keyset: AccountKeys = {
  accountId: "fixture-account", keys: "ready", syncs: true, draft: null, enrolment: null, enrolmentEnded: null,
  pendingEnrolments: [], devices: [], generation: 1, waitingRevocations: 0, error: null,
};
const namespace = (state: Namespace["state"]): Namespace => ({
  state, lastSyncedAt: null, pending: 0, conflicts: [], deferred: [], skipped: [], rejected: [], pendingDeletes: null,
  error: state === "error" ? { code: "offline", message: "The account server did not answer.", at: 1 } : null,
});
const configured: SyncStatus = {
  configured: true, policy: { accountSync: true, accountSyncSecrets: false }, kinds: { settings: { enabled: true, secret: false } },
  status: { state: "idle", lastSyncedAt: null, namespaces: { settings: namespace("idle") } },
};
type State = { id: string; width: number; rtl: boolean; keys: AccountKeys; sync: SyncStatus | null; busy: boolean; withSync: boolean };
const state = (id: string, overrides: Partial<State> = {}): State => ({ id: `ready-storage-${id}`, width: 550, rtl: false, keys: keyset, sync: configured, busy: false, withSync: true, ...overrides });
export const readyStorageStates = [
  state("base"), state("no-sync", { sync: null }), state("unconfigured", { sync: { ...configured, configured: false, status: null } }),
  state("choice", { sync: { ...configured, status: { state: "idle", lastSyncedAt: null, namespaces: { settings: namespace("needs-choice") } } } }),
  state("choice-busy", { busy: true, sync: { ...configured, status: { state: "idle", lastSyncedAt: null, namespaces: { settings: namespace("needs-choice") } } } }),
  state("syncing", { sync: { ...configured, status: { state: "syncing", lastSyncedAt: null, namespaces: { settings: namespace("syncing") } } } }),
  state("synced-at", { sync: { ...configured, status: { state: "idle", lastSyncedAt: Date.UTC(2026, 11, 10, 14, 35), namespaces: {} } } }),
  state("sync-error", { sync: { ...configured, status: { state: "error", lastSyncedAt: null, namespaces: { settings: namespace("error") } } } }),
  state("rotating", { keys: { ...keyset, keys: "rotating" } }), state("busy", { busy: true }),
  state("phone", { withSync: false, keys: { ...keyset, syncs: false } }),
  state("requests", { keys: { ...keyset, pendingEnrolments: [{ id: "fixture-request", deviceId: "fixture-desktop", deviceName: "Робочий компʼютер", kind: "desktop", createdAt: 1 }] } }),
  state("safety-code", { keys: { ...keyset, safetyCode: "FIXTURE-ONLY" } }),
  state("invitation", { keys: { ...keyset, invitation: { link: "https://example.test/invite/fixture", expiresAt: Date.UTC(2099, 0, 1) } } }),
  state("narrow", { width: 290 }), state("rtl", { rtl: true }),
];
export const readyStorageState = (name: string) => readyStorageStates.find(({ id }) => id === name) ?? readyStorageStates[0];
