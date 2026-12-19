import type { Machine } from "@/lib/locations/nodes-api";

export const MACHINE_ROW_NOW = "2026-01-01T00:00:00.000Z";

export const machineOf = (overrides: Partial<Machine>): Machine => ({
  id: "0123456789ab", linked: true, removal: null, name: "Workshop", serverId: "server-test", source: "pairing",
  routes: [{ kind: "ssh", label: "workshop → 127.0.0.1:3000", url: null }], auto: true, addedAt: "", lastSeenAt: null,
  last: { version: "2.9.0", platform: "linux", capabilities: [] },
  reach: "online", route: "ssh", error: null, errorCode: null, slots: { total: 4, busy: 0, free: 4 }, projects: [], satellite: [], agents: true, checkedAt: null,
  ...overrides,
});

export type MachineRowWindow = {
  label: string;
  address: string;
  reach: Machine["reach"];
  statusText: string;
  isDefault: boolean;
};

export type MachineRowState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  machine: Machine | null;
  windows: readonly MachineRowWindow[];
  notice: "offline" | "revoked" | "account-access-revoked" | null;
  errorKey: "settings.machines.error.ssh_failed" | null;
  account: { siteUrl: string; hasKeys: boolean } | null | undefined;
  accountPending: boolean;
  setUpAccount: boolean;
  pairAgain: boolean;
  checkout: boolean;
};

export const MACHINE_ROW_CHECKOUT_ID = "abcdefabcdef";

export const machineRowLocalProject = { id: "proj_app", path: "/Users/me/app", label: "app" } as const;

export const machineRowNodeProject = {
  directory: `/nodes/${MACHINE_ROW_CHECKOUT_ID}/home/me/app`,
  path: "/home/me/app",
  name: "app",
  identity: "github.com/acme/app",
  hubProjectDirectory: machineRowLocalProject.path,
} as const;

const base = {
  width: 360,
  direction: "ltr" as const,
  windows: [],
  notice: null,
  errorKey: null,
  account: undefined,
  accountPending: false,
  setUpAccount: false,
  pairAgain: true,
  checkout: false,
};

const savedWindow: MachineRowWindow = { label: "Workshop", address: "relay://server-test", reach: "online", statusText: "Connected", isDefault: false };

export const machineRowStates: readonly MachineRowState[] = [
  {
    ...base,
    id: "machine-row-base",
    machine: machineOf({
      projects: [
        { directory: "/home/me/app", name: "app", identity: "github.com/acme/app", defaultBranch: "main", worktrees: [] },
        { directory: "/home/me/site", name: "site", identity: "github.com/acme/site", defaultBranch: "main", worktrees: [] },
      ],
      satellite: [{ identity: "github.com/acme/app", files: [], state: "ready", directory: "/home/me/app", fetchedAt: MACHINE_ROW_NOW, error: null }],
    }),
  },
  { ...base, id: "machine-row-busy", machine: machineOf({ slots: { total: 4, busy: 3, free: 1 }, auto: false }) },
  { ...base, id: "machine-row-offline", machine: machineOf({ reach: "unreachable", route: null, errorCode: "node_unreachable", error: "connect ECONNREFUSED" }), notice: "offline" },
  { ...base, id: "machine-row-revoked", machine: machineOf({ reach: "refused", route: null, errorCode: "node_refused", error: "The machine no longer accepts the hub's token" }), notice: "revoked" },
  { ...base, id: "machine-row-account-refused", machine: machineOf({ source: "account", reach: "refused", route: null, errorCode: "node_refused" }), notice: "revoked" },
  {
    ...base,
    id: "machine-row-access-revoked",
    machine: machineOf({ linked: false, reach: "unreachable", errorCode: "account_access_revoked", error: "Account access was revoked on this computer" }),
    windows: [savedWindow],
    notice: "account-access-revoked",
  },
  { ...base, id: "machine-row-window", machine: null, windows: [{ ...savedWindow, isDefault: true }, { label: "Workshop", address: "https://workshop.example:3000", reach: "checking", statusText: "Checking", isDefault: false }] },
  { ...base, id: "machine-row-needs-update", machine: machineOf({ linked: false, reach: "needs_update", route: null }) },
  { ...base, id: "machine-row-ssh-not-connected", machine: machineOf({ reach: "unreachable", route: null, errorCode: "ssh_not_connected" }) },
  {
    ...base,
    id: "machine-row-ssh-failed",
    machine: machineOf({ reach: "checking", route: null, errorCode: "ssh_failed", error: "Permission denied (publickey)" }),
    errorKey: "settings.machines.error.ssh_failed",
  },
  { ...base, id: "machine-row-removal-pending", machine: machineOf({ removal: "pending", reach: "checking", route: null }) },
  { ...base, id: "machine-row-not-in-account", machine: machineOf({}), account: null, setUpAccount: true },
  { ...base, id: "machine-row-in-account", machine: machineOf({ reach: "unreachable", route: null }), account: { siteUrl: "https://account.example", hasKeys: true }, notice: "offline" },
  { ...base, id: "machine-row-account-pending", machine: machineOf({}), accountPending: true },
  {
    ...base,
    id: "machine-row-checkout",
    checkout: true,
    machine: machineOf({
      id: MACHINE_ROW_CHECKOUT_ID,
      name: "Studio",
      projects: [
        { directory: "/home/me/app", name: "app", identity: "github.com/acme/app", defaultBranch: "main", worktrees: [] },
        { directory: "/home/me/docs", name: "docs", identity: "github.com/acme/docs", defaultBranch: "main", worktrees: [] },
      ],
    }),
  },
  {
    ...base,
    id: "machine-row-long-name",
    machine: machineOf({ name: "Workshop build machine in the basement with a name long enough to truncate" }),
  },
  { ...base, id: "machine-row-narrow", width: 220, machine: machineOf({ slots: { total: 4, busy: 3, free: 1 } }) },
  { ...base, id: "machine-row-rtl", direction: "rtl", machine: machineOf({ name: "ورشة العمل", slots: { total: 4, busy: 3, free: 1 } }) },
];
