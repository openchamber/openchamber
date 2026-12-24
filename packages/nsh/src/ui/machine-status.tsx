import { Text, View } from "nsh";

import { nodeIdOfLocation } from "@/lib/locations/location";
import { useNodesStore } from "@/lib/locations/nodes-store";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Icon } from "./icon";
import { typography } from "./typography";

type MachineMark = {
  id: string;
  reach: "checking" | "online" | "unreachable" | "needs_update" | "refused";
  state: "complete" | "partial" | "stale" | "unknown";
};

export type MachineStatusMarkProps = {
  nodeId: string;
  mark?: MachineMark | null;
  testID?: string;
};

export type MachineStatusLinesProps = MachineStatusMarkProps;

function useMark(props: MachineStatusMarkProps) {
  const stored = select(useNodesStore, (state) => state.nodes.get(props.nodeId) ?? null);
  return () => (props.mark === undefined ? stored() : props.mark);
}

function statusKey(nodeId: string, mark: MachineMark | null) {
  if (!nodeId || mark?.id !== nodeId) return null;
  switch (mark.reach) {
    case "checking": return null;
    case "online": return mark.state === "stale" ? "sessions.sidebar.machines.listStale" : null;
    case "unreachable": return "sessions.sidebar.machines.reach.unreachable";
    case "needs_update": return "sessions.sidebar.machines.reach.needsUpdate";
    case "refused": return "sessions.sidebar.machines.reach.refused";
  }
}

function StatusIcon(props: { error: boolean }) {
  return (
    <View class="shrink-0" accessibilityElementsHidden>
      <Icon name={props.error ? "error-warning" : "alert"} class="h-3 w-3" />
    </View>
  );
}

export function MachineStatusMark(props: MachineStatusMarkProps) {
  const mark = useMark(props);
  return () => {
    const key = statusKey(props.nodeId, mark());
    if (!key) return null;
    const error = mark()?.reach === "refused";
    return (
      <View
        testID={props.testID}
        class={`flex-row shrink-0 items-center ${error ? "text-status-error" : "text-status-warning"}`}
        accessibilityLabel={t(key)}
        role="image"
      >
        <StatusIcon error={error} />
      </View>
    );
  };
}

export function MachineStatusLines(props: MachineStatusLinesProps) {
  const mark = useMark(props);
  return () => {
    const key = statusKey(props.nodeId, mark());
    if (!key) return null;
    const error = mark()?.reach === "refused";
    return (
      <View testID={props.testID} class={`flex-row min-w-0 items-center gap-1.5 ${error ? "text-status-error" : "text-status-warning"}`}>
        <StatusIcon error={error} />
        <Text class="min-w-0 shrink text-start">{t(key)}</Text>
      </View>
    );
  };
}

export function ProjectMachineMark(props: { directory: string | undefined; underMachine?: boolean; class?: string; testID?: string }) {
  const nodeId = () => nodeIdOfLocation(props.directory);
  const name = select(useNodesStore, (state) => state.nodes.get(nodeId() ?? "")?.name);
  return () => {
    const id = nodeId();
    if (!id || props.underMachine) return null;
    return (
      <View testID={props.testID} class={`min-w-0 shrink-[2] flex-row items-center gap-1 text-muted-foreground ${props.class ?? ""}`}>
        <Text class={`min-w-0 truncate ${typography("micro")}`}>{name() || t("sessions.sidebar.grouping.machineUnnamed")}</Text>
        <MachineStatusMark nodeId={id} />
      </View>
    );
  };
}
