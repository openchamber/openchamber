import type { MachineUpdateBlock, MachineUpdateRun } from "@/lib/locations/machine-update";
import type { Machine } from "@/lib/locations/nodes-api";

import type { MachineUpdateState } from "./machine-update-action";

export const machineUpdateID = (part: string) => `machine-update-action-${part}`;
export const confirmID = machineUpdateID("confirm");
export const localeID = machineUpdateID("locale");

export type MachineUpdateFixtureState = {
  id: string;
  part: "status" | "row" | "named" | "icon" | "call";
  width: number;
  direction: "ltr" | "rtl";
  machine: Machine;
  updateState: MachineUpdateState;
  progressOnly?: boolean;
  machineId?: string;
};

const available = { support: "remote", check: { kind: "available", current: "2.8.0", latest: "2.9.0" } } as const;

function state(
  name: string,
  part: MachineUpdateFixtureState["part"],
  updateState: MachineUpdateState = available,
  options: { name?: string; width?: number; rtl?: boolean; busy?: number; linked?: boolean; progressOnly?: boolean; machineId?: string } = {},
): MachineUpdateFixtureState {
  const id = machineUpdateID(name);
  const busy = options.busy ?? 0;
  const linked = options.linked ?? true;
  return {
    id,
    part,
    width: options.width ?? 320,
    direction: options.rtl ? "rtl" : "ltr",
    updateState,
    progressOnly: options.progressOnly,
    machineId: options.machineId ?? id,
    machine: {
      id,
      name: options.name ?? "Studio",
      serverId: id,
      source: "manual",
      routes: [],
      auto: false,
      addedAt: "2026-01-01T00:00:00.000Z",
      lastSeenAt: null,
      last: { version: "2.8.0", platform: "linux", capabilities: updateState.support === "remote" ? ["node.update.v1"] : [] },
      reach: linked ? "online" : "unreachable",
      route: null,
      linked,
      removal: null,
      error: null,
      errorCode: null,
      slots: { total: 4, busy, free: 4 - busy },
      projects: null,
      satellite: [],
      agents: true, checkedAt: null,
    },
  };
}

const blocked = (block: MachineUpdateBlock, requiredOpenCode: string | null = null): MachineUpdateState => ({
  support: "remote",
  check: { kind: "blocked", block, current: "2.8.0", latest: "2.9.0", requiredOpenCode },
});
const running = (phase: "queued" | "installing" | "restarting"): MachineUpdateState => ({ ...available, run: { phase } });
const failed = (reason: Extract<MachineUpdateRun, { phase: "failed" }>["reason"], version: string | null = null, error: string | null = null): MachineUpdateState => ({
  ...available, run: { phase: "failed", reason, version, error },
});

export const machineUpdateStatusStates = [
  state("available", "status"),
  state("progress-only", "status", available, { progressOnly: true }),
  state("current", "status", { support: "remote", check: { kind: "current", current: "2.9.0" } }),
  state("check-failed", "status", { support: "remote", check: { kind: "failed" } }),
  state("checking", "status", { support: "remote" }),
  state("installing", "status", running("installing"), { progressOnly: true }),
  state("restarting", "status", running("restarting")),
  state("queued", "status", running("queued")),
  state("on-machine", "status", { support: "on-machine" }),
  state("enterprise", "status", blocked("enterprise")),
  state("opencode-version", "status", blocked("opencode-version", "2.5.0")),
  state("blocked-on-machine", "status", blocked("on-machine")),
  state("failed-install", "status", failed("install")),
  state("failed-version", "status", failed("install", "2.8.0")),
  state("unchanged", "status", failed("unchanged", "2.8.0")),
  state("timeout", "status", failed("timeout"), { progressOnly: true }),
  state("failed-request", "status", failed("request")),
  state("server-error", "status", failed("request", null, "The machine refused the update request.")),
  state("narrow", "status", running("queued"), { name: "Studio West Build Machine", width: 176 }),
  state("rtl", "status", { support: "on-machine" }, { name: "محطة البناء الرئيسية", rtl: true }),
];

export const machineUpdateControlStates = [
  state("row", "row"),
  state("named", "named", available, { busy: 3 }),
  state("icon", "icon", available, { busy: 1 }),
  state("row-disabled", "row", running("installing")),
  state("named-disabled", "named", running("restarting")),
  state("icon-disabled", "icon", running("restarting")),
  state("hidden", "row", blocked("enterprise")),
  state("queued-hidden", "icon", running("queued")),
  state("call", "call", available, { name: "West Studio", busy: 1 }),
  state("call-progress", "call", running("installing")),
  state("call-missing", "call", available, { machineId: "unknown" }),
  state("call-unlinked", "call", {}, { linked: false }),
  state("named-rtl", "named", available, { name: "محطة البناء", rtl: true }),
];

export const machineUpdateConfirmStates = [
  { id: machineUpdateID("confirm-closed"), busy: 0 },
  { id: machineUpdateID("confirm-one"), busy: 1 },
  { id: machineUpdateID("confirm-many"), busy: 3 },
];
