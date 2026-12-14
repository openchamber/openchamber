import type { SessionMachineMoveItemsProps } from "./session-machine-move-items";

export const machineMoveFixtureID = "session-machine-move-items";
export const machineMoveFixtureViewport = { width: 480, height: 690 };
export const machineMoveFixtureControl = "h-7 px-2 flex-row items-center text-[13.5px] leading-[20px]";

export const moveMachineIDs = {
  unnamed: "000000000001",
  workshop: "000000000002",
  offline: "000000000003",
};

const directory = "/workspace/openchamber";
export const machineMoveFixtureMarks = [
  { id: moveMachineIDs.unnamed, name: "", reach: "online", hubProjects: [directory] },
  {
    id: moveMachineIDs.workshop,
    name: "Development workstation at the far end of the workshop",
    reach: "online",
    hubProjects: [],
  },
  { id: moveMachineIDs.offline, name: "Studio", reach: "unreachable", hubProjects: [] },
] as const;

export type SessionMachineMoveItemsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<SessionMachineMoveItemsProps, "directory" | "source" | "projectLabel" | "sessionId" | "title" | "holding">;
};

function state(
  name: string, source: string | null, width: number, direction: "ltr" | "rtl",
  holding?: ReadonlySet<string>,
): SessionMachineMoveItemsState {
  return {
    id: `${machineMoveFixtureID}-${name}`,
    width,
    direction,
    props: { directory, source, projectLabel: "OpenChamber", sessionId: `session-${name}`, title: "Review compiler output", holding },
  };
}

const mainProject = new Set([moveMachineIDs.unnamed]);
export const sessionMachineMoveItemsStates = [
  state("local", null, 320, "ltr", mainProject),
  state("remote", moveMachineIDs.unnamed, 320, "ltr", mainProject),
  state("narrow", null, 220, "ltr", mainProject),
  state("rtl", null, 320, "rtl", mainProject),
];

export const machineMoveEmptyStates = [
  state("empty", null, 320, "ltr"),
  state("remote-only", moveMachineIDs.unnamed, 320, "ltr"),
];
