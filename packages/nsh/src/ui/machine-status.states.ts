import type { MachineStatusMarkProps } from "./machine-status";

type Mark = NonNullable<MachineStatusMarkProps["mark"]>;
type Message = "listStale" | "reach.unreachable" | "reach.needsUpdate" | "reach.refused";

export const machineStatusLocale = "uk";

function state(
  n: number,
  name: string,
  mark: Pick<Mark, "reach" | "state"> | null,
  message: Message | null = null,
  width = 544,
  direction: "ltr" | "rtl" = "ltr",
) {
  const nodeId = n.toString(16).padStart(12, "0");
  return {
    id: `machine-status-${name}`,
    width,
    direction,
    props: { nodeId, mark: mark ? { id: nodeId, ...mark } : undefined },
    message: message ? `sessions.sidebar.machines.${message}` as const : null,
  };
}

export const machineStatusStates = [
  state(1, "missing", null),
  state(2, "checking", { reach: "checking", state: "stale" }),
  state(3, "online-complete", { reach: "online", state: "complete" }),
  state(4, "online-partial", { reach: "online", state: "partial" }),
  state(5, "online-unknown", { reach: "online", state: "unknown" }),
  state(6, "online-stale", { reach: "online", state: "stale" }, "listStale"),
  state(7, "unreachable", { reach: "unreachable", state: "stale" }, "reach.unreachable"),
  state(8, "needs-update", { reach: "needs_update", state: "complete" }, "reach.needsUpdate"),
  state(9, "refused", { reach: "refused", state: "stale" }, "reach.refused"),
  state(10, "narrow", { reach: "refused", state: "complete" }, "reach.refused", 280),
  state(11, "rtl", { reach: "online", state: "stale" }, "listStale", 544, "rtl"),
];
