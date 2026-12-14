import type { TrackerAuthStatus, TrackerDescriptor } from "@/lib/api/types";

import type { TrackerSettingsExtension } from "./tracker-settings";

export type TrackerSettingsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  descriptor: TrackerDescriptor;
  status: TrackerAuthStatus | null;
  extension?: TrackerSettingsExtension;
};

const descriptor = (id: string, name: string, overrides: Partial<TrackerDescriptor["capabilities"]> = {}, authMethods: TrackerDescriptor["authMethods"] = ["oauth"]): TrackerDescriptor => ({
  id,
  name,
  authMethods,
  capabilities: {
    multipleAccounts: false,
    stateUpdate: false,
    children: false,
    labels: false,
    priority: false,
    fields: false,
    filters: { people: false, priority: false, saved: false },
    projectMapping: false,
    sessionComments: false,
    comments: false,
    hostAccess: false,
    ...overrides,
  },
  stateFilters: [],
  urlPatterns: [],
  identifierPattern: "",
});

const connectInfo = { instance: "https://tracker.example.com", instances: { kind: "fixed" as const, origin: "https://tracker.example.com" }, hasClient: true, redirectUri: null };

const youtrackGuest: TrackerSettingsExtension["guest"] = {
  id: "youtrack", name: "YouTrack Bridge", icon: "bug", version: "1.0.0", capabilities: { requested: ["service"], granted: ["service"] },
};

const tokenAndOauth: TrackerSettingsExtension["tracker"] = {
  label: "YouTrack",
  instances: { kind: "user", label: "Server address", placeholder: "https://youtrack.example.com" },
  authMethods: ["oauth", "token"],
  token: { scheme: "bearer", username: false, scopes: ["YouTrack"], createPath: "/tokens" },
  oauth: { scopes: ["YouTrack"] },
};

const userSiteConnect = {
  instance: null,
  instances: { kind: "user" as const, label: "Server address", placeholder: "https://youtrack.example.com" },
  hasClient: false,
  redirectUri: "http://localhost/api/tracker/ext-youtrack/oauth/callback",
};

const acme = { id: "acme", name: "Acme Engineering", user: { name: "Dev Person", avatarUrl: null }, current: true, method: "oauth" as const };
const side = { id: "side", name: "Side Project", current: false, method: "oauth" as const };

export const trackerSettingsStates: readonly TrackerSettingsState[] = [
  { id: "tracker-disconnected", width: 560, direction: "ltr", descriptor: descriptor("tracker-a", "Tracker A"), status: { connected: false, connect: connectInfo } },
  {
    id: "tracker-connected", width: 560, direction: "ltr", descriptor: descriptor("tracker-b", "Tracker B", { multipleAccounts: true }),
    status: { connected: true, account: acme, accounts: [acme, side], connect: connectInfo },
  },
  {
    id: "tracker-attention", width: 560, direction: "ltr", descriptor: descriptor("tracker-c", "Tracker C"),
    status: {
      connected: true,
      account: { ...acme, health: { state: "needs-attention", reason: "The token expired. Sign in again to keep reading issues.", checkedAt: 1 } },
      accounts: [],
      connect: connectInfo,
    },
  },
  { id: "tracker-unsupported", width: 560, direction: "ltr", descriptor: descriptor("tracker-d", "Tracker D", {}, []), status: { connected: false } },
  { id: "tracker-loading", width: 560, direction: "ltr", descriptor: descriptor("tracker-e", "Tracker E"), status: null },
  {
    id: "tracker-ext-both", width: 560, direction: "ltr",
    descriptor: descriptor("ext-youtrack", "YouTrack", { multipleAccounts: true }, ["oauth", "token"]),
    status: { connected: false, connect: userSiteConnect },
    extension: { guest: youtrackGuest, tracker: tokenAndOauth },
  },
  {
    id: "tracker-ext-token", width: 560, direction: "ltr",
    descriptor: descriptor("ext-youtrack-token", "YouTrack", {}, ["token"]),
    status: { connected: false, connect: { ...userSiteConnect, instance: "https://yt.example.com" } },
    extension: { guest: youtrackGuest, tracker: { ...tokenAndOauth, authMethods: ["token"], oauth: undefined } },
  },
  {
    id: "tracker-ext-service", width: 560, direction: "ltr",
    descriptor: descriptor("ext-service", "Service Tracker", {}, []),
    status: { connected: false, accounts: [] },
    extension: { guest: youtrackGuest, tracker: { ...tokenAndOauth, authMethods: [], token: undefined, oauth: undefined, login: { hint: "Sign in from the extension's own page." } } },
  },
  { id: "tracker-narrow", width: 280, direction: "ltr", descriptor: descriptor("tracker-f", "Tracker with a long provider name"), status: { connected: false, connect: connectInfo } },
  { id: "tracker-rtl", width: 560, direction: "rtl", descriptor: descriptor("tracker-g", "Tracker G"), status: { connected: true, account: acme, accounts: [acme], connect: connectInfo } },
];
