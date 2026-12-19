import type { AccountMachine } from "@/lib/account/machines";
import type { AccountStatus, AccountSummary, SignInState } from "@/lib/account/status";
import type { Machine } from "@/lib/locations/nodes-api";

export const machineModes = ["signed-out", "sign-in-error", "sign-in-busy", "ready", "empty", "loading", "load-error", "unavailable"] as const;
export type MachineMode = (typeof machineModes)[number];

export const machineAccount: AccountSummary = {
  id: "fixture-account", email: "developer@example.test", firstName: null, lastName: null, hasAvatar: false,
  managedBy: null, siteUrl: "https://example.test", signedInAt: 0, checkedAt: 0, owner: true,
};

export const waitingFlow: SignInState = {
  state: "waiting", userCode: "DEMO-1234", verificationUri: "https://example.test/verify",
  verificationUriComplete: "https://example.test/verify?demo=1", expiresAt: 0,
};

export function machineStatus(mode: MachineMode, waiting = false): AccountStatus {
  if (mode === "unavailable") return { available: false, reason: "enterprise_mode" };
  return {
    available: true, apiHost: "example.test", production: false, reachable: true, machine: null,
    accounts: ["signed-out", "sign-in-error", "sign-in-busy"].includes(mode) ? [] : [machineAccount],
    signIn: waiting ? waitingFlow : null,
  };
}

const desktop: AccountMachine = {
  id: "fixture-desktop", instanceId: "desktop-instance", source: "account", serverId: "desktop",
  name: "Development Mac", surface: "desktop", platform: "macos", version: null, online: true,
  lastSeenAt: null, relay: "connected", current: false, routeCheck: "verified",
  routes: [{ kind: "relay", relayUrl: "https://relay.example.test", serverId: "desktop",
    hostEncPubJwk: { kty: "EC", crv: "P-256", x: "fixture-x", y: "fixture-y" }, sig: null }],
};

export const accountMachineRows: AccountMachine[] = [
  desktop,
  { ...desktop, id: "fixture-offline", instanceId: "offline-instance", serverId: "offline", name: "Build server", surface: "server", online: false },
  { ...desktop, id: "fixture-fail", instanceId: "fail-instance", serverId: "fail", name: "Fallback server", surface: "server" },
  { ...desktop, id: "fixture-refused", instanceId: "refused-instance", serverId: "refused", name: "خادم التطوير الذي يحتاج إلى إعادة الإعداد",
    surface: "server", routeCheck: "refused", routes: [] },
  { ...desktop, id: "fixture-saved", instanceId: "saved-instance", serverId: "saved", name: "Already saved" },
  { ...desktop, id: "fixture-current", instanceId: "current-instance", serverId: "current", name: "Current machine", current: true },
];

const hubBase: Machine = {
  id: "fixture-hub", serverId: "hub", name: "Studio Server", routes: [], source: "desktop",
  linked: true, removal: null, auto: false, addedAt: "2026-01-01T00:00:00.000Z", lastSeenAt: null,
  last: null, reach: "online", route: null, error: null, errorCode: null, slots: null,
  projects: null, satellite: [], agents: true, checkedAt: null,
};
export const fixtureHubMachines: Machine[] = [
  { ...hubBase, routes: [{ kind: "direct", label: "LAN", url: "https://studio.example.test" }] },
  { ...hubBase, id: "fixture-hub-pair", serverId: "hub-pair", name: "Pairing Only",
    routes: [{ kind: "direct", label: "LAN", url: "http://127.0.0.1:3000" }] },
  { ...hubBase, id: "fixture-hub-fallback", serverId: "fail", name: "Fallback server",
    routes: [{ kind: "direct", label: "LAN", url: "https://fallback.example.test" }] },
];
export const fixtureSavedIds = new Set(["saved-instance"]);
