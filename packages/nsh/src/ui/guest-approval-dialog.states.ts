import type { InstalledGuest } from "@/lib/guests/types";

export type GuestApprovalDialogState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  locale: "en" | "uk" | "ar";
  guest: InstalledGuest;
  closed?: boolean;
  busy?: boolean;
  later?: boolean;
  phone?: boolean;
};

const teapot: InstalledGuest = {
  id: "teapot-tools",
  name: "Teapot Tools",
  version: "1.0.0",
  icon: "cup",
  opencodePlugin: true,
  capabilities: { requested: ["opencodePlugin"], granted: [] },
};

const marks: InstalledGuest = {
  id: "deploy-log",
  name: "Deploy Log",
  icon: "rocket",
  marks: true,
  service: { runtime: "host", granted: false },
  capabilities: { requested: ["service", "marks"], granted: [] },
};

const links: InstalledGuest = {
  ...marks,
  entry: "panel/index.html",
  links: {
    action: "open",
    keys: ["DEPLOY", "BUILD"],
    urls: { origin: "https://deploy.example", identifierPattern: "[0-9]+", patterns: [], itemTemplate: null },
  },
  capabilities: { requested: ["links", "marks"], granted: [] },
};

const service: InstalledGuest = {
  ...marks,
  service: {
    runtime: "host",
    granted: false,
    provides: ["browser", "source-control", "notifications", "tracker", "quota"],
    permissions: { exec: ["git", "node"], sockets: ["https://build.example", "https://deploy.example"] },
    schedule: [
      { id: "daily", cron: "0 9 * * *", timezone: "Europe/Kyiv" },
      { id: "hourly", cron: "0 * * * *" },
    ],
    keepRunning: true,
  },
  sourceControl: { label: "Build Code", defaultInstances: [], custom: true },
  quota: { providers: ["build", "deploy"] },
  mentions: { label: "Deploy" },
  sessionEvents: { events: ["turn-finished", "session-created"], content: false },
  capabilities: { requested: ["service"], granted: [] },
};

const access: InstalledGuest = {
  ...teapot,
  name: "Nightly Build Reports and Deployment History",
  integration: { name: "Build Reports", description: "", auth: "host", apiOrigin: "https://api.build.example" },
  filesystem: ["~/projects/build/reports/current/previous-deployments/summary.json", "~/reports/*"],
  origins: ["https://build.example", "https://deploy.example"],
  urlSchemes: ["buildreports", "deploylog"],
  waits: [{ id: "build", title: "Nightly build completed" }, { id: "deploy", title: "Deployment finished" }],
  capabilities: { requested: ["filesystem", "origins", "urlSchemes", "network", "wake"], granted: [] },
};

const base = { width: 1280, height: 800, direction: "ltr", locale: "en", guest: teapot } as const;

export const guestApprovalDialogStates: readonly GuestApprovalDialogState[] = [
  { ...base, id: "guest-approval-dialog-base", later: true },
  { ...base, id: "guest-approval-dialog-closed", closed: true, later: true },
  { ...base, id: "guest-approval-dialog-busy", busy: true, later: true },
  { ...base, id: "guest-approval-dialog-empty", guest: { ...teapot, version: undefined, capabilities: { requested: [], granted: [] } } },
  { ...base, id: "guest-approval-dialog-marks-link", guest: marks },
  { ...base, id: "guest-approval-dialog-marks-panel", guest: links },
  { ...base, id: "guest-approval-dialog-attach", guest: { ...links, links: { action: "attach", keys: ["DEPLOY"], urls: null } } },
  { ...base, id: "guest-approval-dialog-phone-panel", width: 390, phone: true, guest: { ...links, entryMobile: true } },
  { ...base, id: "guest-approval-dialog-narrow", width: 390, phone: true, locale: "uk", guest: { ...access, links: links.links,
    capabilities: { requested: [...access.capabilities.requested, "links"], granted: [] } } },
  { ...base, id: "guest-approval-dialog-rtl", direction: "rtl", locale: "ar", guest: links, later: true },
  { ...base, id: "guest-approval-dialog-service", guest: service },
  { ...base, id: "guest-approval-dialog-quota-empty", guest: {
    ...service, service: { runtime: "host", granted: false, provides: ["quota"] }, quota: undefined,
  } },
  { ...base, id: "guest-approval-dialog-workspace", guest: { ...teapot, capabilities: {
    requested: ["prompt", "sessions", "files", "model", "shells", "knowledge", "microphone", "conversation"], granted: [],
  } } },
  { ...base, id: "guest-approval-dialog-session", guest: { ...teapot, capabilities: {
    requested: ["opencode", "providerAccounts", "transcript", "sessionControl", "sessionAnswers", "instructions", "skills"], granted: [],
  } } },
];

export function guestApprovalDialogState(id?: string) {
  return guestApprovalDialogStates.find((state) => state.id === id) ?? guestApprovalDialogStates[0];
}
