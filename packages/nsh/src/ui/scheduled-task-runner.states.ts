import type { ScheduledTaskRunnerLineProps } from "./scheduled-task-runner";

type RunnerInput = Pick<ScheduledTaskRunnerLineProps, "task" | "devices" | "otherRunner">;
type RunnerVariant = Omit<RunnerInput, "task"> & { task?: Partial<RunnerInput["task"]> };

const task: RunnerInput["task"] = {
  id: "nightly",
  name: "Nightly",
  enabled: false,
  runsOn: "home",
  syncEnabled: true,
  schedule: { kind: "daily" },
  execution: { prompt: "Run the nightly task" },
  state: { createdAt: 1, updatedAt: 1 },
};

export const homeName = "Home Mac";
export const longName = "Build and release workstation in the second floor operations room";
const devices: NonNullable<RunnerInput["devices"]> = {
  names: new Map([["here", "Work laptop"], ["home", ` ${homeName} `], ["unnamed", null], ["blank", " \t "], ["long", longName]]),
  current: new Set(["here"]),
};

export const scheduledTaskRunnerLocale = "de";
export const scheduledTaskRunnerId = "scheduled-task-runner";

export function runnerCaseId(name: string) {
  return `${scheduledTaskRunnerId}-${name}`;
}

function state(
  name: string,
  variant: RunnerVariant,
  { disabled = false, width = 320, direction = "ltr" }: { disabled?: boolean; width?: number; direction?: "ltr" | "rtl" } = {},
) {
  const { task: changes, ...input } = variant;
  return {
    id: runnerCaseId(name),
    width,
    direction,
    props: { ...input, task: { ...task, ...changes }, disabled },
  };
}

const named = { devices, otherRunner: { id: "home", name: homeName } };

export const scheduledTaskRunnerStates = [
  state("named", named),
  state("disabled", named, { disabled: true }),
  state("missing-device", { devices, task: { runsOn: "missing" }, otherRunner: { id: "missing", name: null } }),
  state("unnamed-device", { devices, task: { runsOn: "unnamed" }, otherRunner: { id: "unnamed", name: null } }),
  state("blank-name", { devices, task: { runsOn: "blank" }, otherRunner: { id: "blank", name: null } }),
  state("narrow", { devices, task: { runsOn: "long" }, otherRunner: { id: "long", name: longName } }, { width: 224 }),
  state("rtl", named, { direction: "rtl" }),
  state("current-device", { devices, task: { runsOn: "here" }, otherRunner: null }),
  state("enabled-here", { devices, task: { enabled: true }, otherRunner: null }),
  state("sync-off", { devices, task: { syncEnabled: false }, otherRunner: null }),
  state("unsynced", { devices, task: { syncEnabled: undefined }, otherRunner: null }),
  state("no-runner", { devices, task: { runsOn: undefined }, otherRunner: null }),
  state("loop-file", { devices, task: { loopFile: "loop.md" }, otherRunner: null }),
  state("accounts-unavailable", { devices: null }),
  state("accounts-unavailable-unknown", { devices: null, task: { runsOn: "missing" } }),
];
