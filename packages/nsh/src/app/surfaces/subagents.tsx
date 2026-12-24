import { computed } from "nsh";

import { findSubagentTask } from "@/components/chat/subagents/subagentTask";
import { formatTelemetryTokens } from "@/components/chat/work-status/telemetry";
import { subagentElapsedMs, subagentRowLook, useSubagentRows } from "@/components/chat/work-status/useSubagentRows";
import type { SubagentRow } from "@/components/chat/work-status/useSubagentRows";
import type { FormRequest, PermissionRequest } from "@/lib/opencode/model";
import { cancelForm, replyToForm, respondToPermission } from "@/sync/session-actions";
import { sessionReadDirectory } from "@/sync/session-read-directory";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { useDirectorySync } from "@/sync/sync-context";
import type { State } from "@/sync/types";

import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { SubagentsPanel } from "../../ui/subagents-panel";
import type { SubagentPanelDetails } from "../../ui/subagents-panel";
import { openChildSession } from "./open-child";
import type { SurfaceProps } from "./types";

const NO_FORMS: FormRequest[] = [];
const NO_PERMISSIONS: PermissionRequest[] = [];

const formProps = () => ({ replyToForm, cancelForm });

const permissionProps = (permission: PermissionRequest) => ({
  onResponse: (response: "once" | "always" | "reject", note?: string) => {
    void respondToPermission(permission.sessionID, permission.id, response, undefined, note).catch(() => undefined);
  },
});

export function SubagentsSurface(props: SurfaceProps & { sessionId?: string }) {
  const selected = select(useSessionUIStore, (state) => state.currentSessionId);
  const sessionId = () => props.sessionId ?? selected();
  const rows = useHook(() => useSubagentRows(sessionId(), props.directory));
  const directoryState = useHook(() => useDirectorySync((state: State) => state, props.directory ?? undefined));
  const tokensById = computed(() => new Map(rows().map((row) => [row.child.id, formatTelemetryTokens(row.tokens)])));
  const details = computed(() => {
    const parentId = sessionId();
    const state = directoryState();
    const byChild = new Map<string, SubagentPanelDetails>();
    for (const { child } of rows()) {
      byChild.set(child.id, {
        task: parentId ? findSubagentTask(state.message[parentId], state.message[child.id], state.part, child.id) : null,
        forms: state.form[child.id] ?? NO_FORMS,
        permissions: state.permission[child.id] ?? NO_PERMISSIONS,
        formPropsFor: formProps,
        permissionPropsFor: permissionProps,
      });
    }
    return byChild;
  });

  return (
    <SubagentsPanel
      testID={props.testID}
      directory={props.directory}
      rows={rows()}
      detailsBySession={details()}
      openChildSession={(childId: string, label: string, childDirectory?: string) => openChildSession(props.directory, childId, label, childDirectory)}
      rowPresentation={{
        subagentRowLook,
        subagentElapsedMs,
        sessionReadDirectory: (child: SubagentRow["child"]) => sessionReadDirectory(child.id, child.directory),
        formattedTelemetryTokens: (child: SubagentRow["child"]) => tokensById().get(child.id),
      }}
    />
  );
}
