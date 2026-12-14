import type { SpaceEntry } from "@/lib/spaces/spaces-api";

type Options = {
  enabled?: boolean;
  running?: number;
  unknown?: "error" | "unread";
  write?: "pending" | "fail" | "partial";
  idleRead?: "pending" | "fail";
  idleWrite?: "fail";
  idleEnabled?: boolean;
  hours?: number;
  unfiled?: boolean;
  mobile?: boolean;
  width?: number;
  rtl?: boolean;
};
const state = (name: string, options: Options = {}) => ({
  id: `isolated-spaces-settings-${name}`,
  width: options.width ?? 650,
  direction: options.rtl ? "rtl" as const : "ltr" as const,
  options,
});
export const isolatedSpacesSettingsStates = [
  state("disabled"),
  state("enabled", { enabled: true, idleEnabled: true, hours: 8 }),
  state("idle-off", { enabled: true, idleEnabled: false }),
  state("idle-default", { enabled: true, idleEnabled: true }),
  state("idle-unread", { enabled: true, idleRead: "pending" }),
  state("idle-error", { enabled: true, idleRead: "fail" }),
  state("idle-rollback", { enabled: true, idleEnabled: true, hours: 8, idleWrite: "fail" }),
  state("one-running", { enabled: true, running: 1 }),
  state("several-running", { enabled: true, running: 2 }),
  state("unknown", { enabled: true, unknown: "unread" }),
  state("read-error", { enabled: true, unknown: "error" }),
  state("switch-saving", { write: "pending" }),
  state("switch-error", { write: "fail" }),
  state("partial-stop", { enabled: true, running: 1, write: "partial" }),
  state("unfiled", { enabled: true, unfiled: true }),
  state("narrow", { enabled: true, idleEnabled: true, unfiled: true, width: 300, mobile: true }),
  state("rtl", { enabled: true, idleEnabled: true, unfiled: true, width: 380, rtl: true }),
];

export const runningSpaces = (count: number) => Array.from({ length: count }, (_, index) => ({
  id: String(index + 1).padStart(12, "0"), name: index ? "Documentation" : "Підготовка змін", state: "running",
}));
export const unfiledSpace: SpaceEntry = {
  id: "000000000012", name: "Підготовка змін", state: "running", placeId: "local", machine: null,
  projectDirectory: null, directory: "/spaces/000000000012", projectFolder: { path: "/work", found: true },
  stoppedIdle: false, step: null, failure: null, network: null, grants: [], access: "granted",
  needsAccess: [], accessFailures: [], damage: null, setup: null,
};
export const failedStop = { id: "000000000001", name: "Підготовка змін", code: "space_busy", message: "A command is running." };
