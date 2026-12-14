import type { NodeMark } from "@/lib/locations/nodes-store";
import type { SettingsTargetArea } from "@/lib/settings/machine-target";

export const targetMachine = "31a2b3c4d5e6";
export const targetMachineName = "Build machine";
export const targetCheckout = `/nodes/${targetMachine}/project`;
export const targetRoot = `/nodes/${targetMachine}@settings`;

export type MachineTargetState = {
  id: string;
  area: SettingsTargetArea;
  scope: "checkout" | "machine";
  machine: string | null;
  directory: string | null;
  routeDirectory: string | null;
  reach?: NodeMark["reach"];
  projectsKnown?: boolean;
  support?: "supported" | "failed" | "forbidden" | "unsupported";
  enterpriseMode?: boolean;
  pending?: boolean;
  available: boolean;
  width: number;
  direction: "ltr" | "rtl";
};

function state(name: string, options: Partial<MachineTargetState> = {}): MachineTargetState {
  return {
    id: `settings-machine-target-${name}`,
    area: "opencode",
    scope: "checkout",
    machine: targetMachine,
    directory: targetCheckout,
    routeDirectory: targetCheckout,
    reach: "online",
    projectsKnown: true,
    support: "supported",
    enterpriseMode: false,
    available: true,
    width: 480,
    direction: "ltr",
    ...options,
  };
}

export const settingsMachineTargetStates = [
  state("local", { machine: null, directory: null, routeDirectory: null, reach: undefined, support: undefined }),
  state("remote"),
  state("remote-locked", { scope: "machine", directory: null, routeDirectory: targetRoot, enterpriseMode: true }),
  state("pending", { reach: undefined, available: false, support: undefined, pending: true }),
  state("checking", { reach: "checking", available: false, support: undefined }),
  state("reading-support", { support: undefined }),
  state("offline", { reach: "unreachable", available: false }),
  state("update", { reach: "needs_update", available: false }),
  state("refused", { reach: "refused", available: false }),
  state("missing-checkout", { available: false }),
  state("local-missing-checkout", { machine: null, directory: "/missing", routeDirectory: "/missing", available: false }),
  state("unknown-projects", { available: false, projectsKnown: false }),
  state("failed", { support: "failed" }),
  state("unsupported", { area: "usage", support: "unsupported", directory: null, routeDirectory: targetRoot, direction: "rtl", width: 305 }),
  state("forbidden", { support: "forbidden" }),
];

export const settingsMachineTargetStateOf = (id: string) => settingsMachineTargetStates.find((state) => state.id === id) ?? settingsMachineTargetStates[0]!;
