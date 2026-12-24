import { computed, untracked } from "nsh";
import type { JSX } from "nsh";

import type { SessionSidebarRow } from "@/components/session/sidebar/sessionSidebarRowModel";
import { useReportedMachineSession } from "@/hooks/useReportedMachineSession";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { useNodesStore } from "@/lib/locations/nodes-store";
import { openSessionOnMachine } from "@/lib/router/openSessionFromRoute";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { select } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { RemoteSessionRow, remoteAsSessionRow } from "./remote-session-row";
import type { RemoteSessionRowProps } from "./remote-session-row";

type SessionRow = Extract<SessionSidebarRow, { kind: "session" }>;

export function RemoteSessionRowHost(props: Pick<RemoteSessionRowProps, "row" | "onOpened" | "testID"> & { renderSession: (row: () => SessionRow) => JSX.Element }) {
  const nodes = select(useNodesStore, (state) => state.nodes);
  const machine = computed(() => {
    const { serverId } = props.row.remote;
    if (!serverId) return null;
    for (const node of nodes().values()) if (node.serverId === serverId) return node;
    return null;
  });
  const cached = useHook(() => useReportedMachineSession(props.row.remote.id, machine()?.id, machine()?.reach === "online"));
  const currentId = select(useSessionUIStore, (state) => state.currentSessionId);
  const currentDirectory = select(useSessionUIStore, (state) => state.currentSessionDirectory);
  const selected = () => machine() !== null && currentId() === props.row.remote.id && nodeIdOfLocation(currentDirectory()) === machine()?.id;
  const session = computed<SessionRow | null>((previous) => {
    const found = cached();
    return found ? remoteAsSessionRow(props.row, found, machine()?.name || props.row.remote.machineName) : previous ?? null;
  });
  const known = computed(() => cached() !== null);
  return () => {
    const first = known() ? untracked(session) : null;
    if (first) return props.renderSession(() => session() ?? first);
    return <RemoteSessionRow testID={props.testID} row={props.row} machine={machine()} selected={selected()} openSessionOnMachine={openSessionOnMachine} onOpened={props.onOpened} />;
  };
}
