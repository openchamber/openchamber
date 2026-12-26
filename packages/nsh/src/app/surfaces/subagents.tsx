import { computed, signal, untracked } from "nsh";

import { dropFormDraft, formDraftScope, loadFormDraft, saveFormDraft } from "@/components/chat/formDrafts";
import { canSavePermission, describeSavePatterns } from "@/components/chat/permissionSummary";
import { findSubagentTask } from "@/components/chat/subagents/subagentTask";
import { formatTelemetryTokens } from "@/components/chat/work-status/telemetry";
import { subagentElapsedMs, subagentRowLook, useSubagentRows } from "@/components/chat/work-status/useSubagentRows";
import type { SubagentRow } from "@/components/chat/work-status/useSubagentRows";
import { formatPathForDisplay } from "@/lib/directoryDisplay";
import type { FormRequest, PermissionRequest } from "@/lib/opencode/model";
import { readWebSearchConsent } from "@/lib/opencode/websearch";
import { cancelForm, replyToForm, respondToPermission } from "@/sync/session-actions";
import { sessionReadDirectory } from "@/sync/session-read-directory";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { useDirectorySync } from "@/sync/sync-context";
import type { State } from "@/sync/types";

import { livePermissionHints } from "../../chat/contracts/permission";
import { filesystemHome } from "../../sources/filesystem-home";
import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { getRuntimeKey } from "../../state/runtime-switch";
import { permissionContentOf } from "../../ui/permission-content";
import { SubagentsPanel } from "../../ui/subagents-panel";
import type { SubagentPanelDetails } from "../../ui/subagents-panel";
import { formFailureOf } from "../composer/live-forms";
import { liveSourceCommands } from "../composer/permission-source";
import { chatActionUnavailable } from "../connection/action-availability";
import { openChildSession } from "./open-child";
import { createSubagentRequests } from "./subagent-requests";
import type { SurfaceProps } from "./types";

export function SubagentsSurface(props: SurfaceProps & { sessionId?: string }) {
  const selected = select(useSessionUIStore, (state) => state.currentSessionId);
  const sessionId = () => props.sessionId ?? selected();
  const rows = useHook(() => useSubagentRows(sessionId(), props.directory));
  const directoryState = useHook(() => useDirectorySync((state: State) => state, props.directory ?? undefined));
  const childIds = computed(() => rows().map((row) => row.child.id));
  const requests = createSubagentRequests(childIds, () => props.directory);
  const displayPath = (path: string) => formatPathForDisplay(path, filesystemHome()?.home);
  const shortcutHints = livePermissionHints();
  const sourceCommand = liveSourceCommands(() => childIds().flatMap((id) => requests.permissions.of(id)), () => props.directory ?? "");
  const responding = signal<ReadonlySet<string>>(new Set());
  const responded = signal<ReadonlySet<string>>(new Set());
  const respond = async (permission: PermissionRequest, reply: "once" | "always" | "reject", note?: string) => {
    if (untracked(chatActionUnavailable) || untracked(responding).has(permission.id)) return;
    responding.update((ids) => new Set(ids).add(permission.id));
    try {
      await respondToPermission(permission.sessionID, permission.id, reply, undefined, note);
      responded.update((ids) => new Set(ids).add(permission.id));
    } catch (error) {
      console.error("[PermissionCard] Failed to respond to permission:", error);
      requests.permissions.refresh();
    } finally {
      responding.update((ids) => new Set([...ids].filter((id) => id !== permission.id)));
    }
  };
  const permissionProps = (permission: PermissionRequest) => ({
    isFromSubagent: true,
    content: { ...permissionContentOf(permission, sourceCommand(permission)), displayPath },
    permissionResponse: {
      get isResponding() { return responding().has(permission.id); },
      get hasResponded() { return responded().has(permission.id); },
      respond: (reply: "once" | "always" | "reject", note?: string) => void respond(permission, reply, note),
    },
    actions: {
      offline: chatActionUnavailable(),
      canSave: canSavePermission(permission.save),
      savePatterns: describeSavePatterns(permission.action, permission.save ?? []).map(displayPath),
      shortcutHints: shortcutHints(permission),
    },
  });
  const drafts = {
    scope: (form: FormRequest, directory: string | undefined) => formDraftScope(form, directory, getRuntimeKey()),
    load: loadFormDraft,
    save: saveFormDraft,
    drop: dropFormDraft,
  };
  const orRefresh = async (reply: Promise<void>) => {
    try {
      await reply;
    } catch (error) {
      requests.forms.refresh();
      throw error;
    }
  };
  const formProps = (form: FormRequest) => ({
    consent: readWebSearchConsent(form),
    isFromSubagent: true,
    offline: chatActionUnavailable(),
    drafts,
    failureOf: formFailureOf,
    replyToForm: (...reply: Parameters<typeof replyToForm>) => orRefresh(replyToForm(...reply)),
    cancelForm: (session: string, id: string) => orRefresh(cancelForm(session, id)),
  });
  const tokensById = computed(() => new Map(rows().map((row) => [row.child.id, formatTelemetryTokens(row.tokens)])));
  const details = computed(() => {
    const parentId = sessionId();
    const state = directoryState();
    const byChild = new Map<string, SubagentPanelDetails>();
    for (const { child } of rows()) {
      byChild.set(child.id, {
        task: parentId ? findSubagentTask(state.message[parentId], state.message[child.id], state.part, child.id) : null,
        forms: requests.forms.of(child.id),
        permissions: requests.permissions.of(child.id),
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
