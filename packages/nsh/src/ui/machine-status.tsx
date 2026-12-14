import { Text, View } from "nsh";

import { t } from "../lib/i18n";
import { Icon } from "./icon";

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

function statusKey({ nodeId, mark }: MachineStatusMarkProps) {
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
  return () => {
    const key = statusKey(props);
    if (!key) return null;
    const error = props.mark?.reach === "refused";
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
  return () => {
    const key = statusKey(props);
    if (!key) return null;
    const error = props.mark?.reach === "refused";
    return (
      <View testID={props.testID} class={`flex-row min-w-0 items-center gap-1.5 ${error ? "text-status-error" : "text-status-warning"}`}>
        <StatusIcon error={error} />
        <Text class="min-w-0 shrink text-start">{t(key)}</Text>
      </View>
    );
  };
}
