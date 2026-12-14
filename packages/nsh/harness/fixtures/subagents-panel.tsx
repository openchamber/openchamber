import { host, platform, View } from "nsh";

import { useSessionUIStore } from "@/sync/session-ui-store";
import type { SubagentRow } from "@/components/chat/work-status/useSubagentRows";

import { setLocale } from "../../src/lib/i18n";
import { SubagentsPanel } from "../../src/ui/subagents-panel";
import {
  SUBAGENTS_PARENT, subagentsPanelCase, subagentsPanelDetails, subagentsPanelRows, subagentsPanelStates,
} from "../../src/ui/subagents-panel.states";
import { probe } from "../probe";

function rowLook(row: SubagentRow) {
  if (row.blocked) return { icon: "alert", color: "var(--status-warning)", labelKey: "chat.workStatus.subagent.needsPermission" } as const;
  if (row.asked) return { icon: "alert", color: "var(--status-warning)", labelKey: "chat.workStatus.subagent.askedQuestion" } as const;
  if (row.busy) return { icon: "record-circle", color: "var(--status-info)", labelKey: "chat.workStatus.subagent.working" } as const;
  if (row.failed) return { icon: "close-circle", color: "var(--status-error)", labelKey: "chat.workStatus.subagent.failed" } as const;
  if (row.done) return { icon: "checkbox-circle", color: "var(--status-success)", labelKey: "chat.workStatus.subagent.done" } as const;
  return { icon: "time", color: undefined, labelKey: null } as const;
}

function fixture(caseId: string) {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = subagentsPanelCase(caseId);
  if (state.rtl) void setLocale("ar");
  useSessionUIStore.setState({ currentSessionId: state.parent === false ? null : SUBAGENTS_PARENT });
  return (
    <View testID="fixture" class="self-start" style={{ width: state.width ?? 400, height: 480, direction: state.rtl ? "rtl" : "ltr" }}>
      <SubagentsPanel
        testID={state.id}
        directory={state.directory}
        rows={subagentsPanelRows(state)}
        detailsBySession={subagentsPanelDetails(state)}
        rowPresentation={{ subagentRowLook: rowLook, subagentElapsedMs: () => 1000 }}
        openChildSession={(id, label, directory) => probe(`open:${id}:${label}:${directory}`)()}
      />
    </View>
  );
}

export function SubagentsPanelFixture() {
  return fixture(String(host.params.case ?? ""));
}

export const subagentsPanelVariants = subagentsPanelStates.slice(1).map(({ id }) => (
  [`subagents-panel-${id}`, () => fixture(id)] as const
));
