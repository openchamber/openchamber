import type { DesktopWindows } from "@/components/sections/machines/MachinesSection";
import type { AccountMachine as ListedDevice } from "@/lib/account/machines";
import type { AccountSummary } from "@/lib/account/status";
import type { AccountMachine } from "@/lib/locations/machine-work-api";
import type { Machine } from "@/lib/locations/nodes-api";

export const machine: Machine = {
  id: "desk", serverId: "desk-server", name: "Робоча станція — основний компʼютер", source: "password",
  linked: true, removal: null, routes: [], auto: true, addedAt: "2026-01-01T00:00:00Z", lastSeenAt: null,
  last: null, reach: "online", route: null, error: null, errorCode: null, slots: null, projects: [], satellite: [], agents: true, checkedAt: null,
};

export const account: AccountSummary = {
  id: "fixture-account", email: "fixture@example.test", firstName: null, lastName: null, hasAvatar: false,
  managedBy: null, siteUrl: "https://example.test", signedInAt: 0, checkedAt: 0, owner: false,
};

export const pendingMachine: AccountMachine = {
  deviceId: "pending", instanceId: null, serverId: "pending-server", name: "Build computer", surface: "desktop",
  nodeId: null, state: "not-connected", error: null,
};

export const listedDevice: ListedDevice = {
  source: "account", id: "listed", instanceId: null, serverId: "listed-server", name: "Account computer",
  surface: "desktop", platform: null, version: null, online: true, lastSeenAt: null, relay: "none", current: false,
  routes: [], routeCheck: "none",
};

const noop = () => undefined;
export const desktopWindows: DesktopWindows = {
  hosts: [{ id: "desk-host", label: "My window", url: "https://example.test", nodeId: machine.id }],
  loading: false,
  refresh: noop,
  controlsFor: (host) => ({ label: host.label, address: host.url, status: null, isDefault: false, isCurrent: false, switchTo: noop, openWindow: noop, setDefault: noop, edit: noop, remove: async () => undefined }),
  connectAccountMachine: async () => "unreachable",
};

type State = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  policy: "unknown" | "off" | "on";
  list: "loading" | "empty" | "error" | "hub-off" | "rows";
  local: "loading" | "ready" | "failed" | "saving";
  account: "unavailable" | "signed-out" | "signed-in";
  accountRows: boolean;
  desktop: boolean;
  canAdd: boolean;
  phone: boolean;
  adding: boolean;
};

const state = (id: string, overrides: Partial<State> = {}): State => ({
  id: `machines-section-${id}`, width: 440, direction: "ltr", policy: "on", list: "empty", local: "ready",
  account: "unavailable", accountRows: false, desktop: false, canAdd: false, phone: false, adding: false,
  ...overrides,
});

export const machinesSectionStates = [
  state("base", { account: "signed-out", canAdd: true, phone: true }),
  state("policy-unknown", { policy: "unknown" }),
  state("policy-off", { policy: "off" }),
  state("loading", { list: "loading", local: "loading", account: "signed-out" }),
  state("error", { list: "error", local: "failed" }),
  state("hub-off", { list: "hub-off" }),
  state("hub-off-desktop", { list: "hub-off", desktop: true }),
  state("empty-account", { account: "signed-in", phone: true }),
  state("rows", { list: "rows", desktop: true, account: "signed-in" }),
  state("account-rows", { account: "signed-in", accountRows: true }),
  state("adding", { adding: true }),
  state("narrow", { width: 280, list: "rows" }),
  state("rtl", { direction: "rtl", account: "signed-out", canAdd: true, phone: true }),
];

export const machinesSectionState = (id: string) => machinesSectionStates.find((entry) => entry.id === id) ?? machinesSectionStates[0];
export const machineFailure = "A diagnostic line from the configured machine.";
