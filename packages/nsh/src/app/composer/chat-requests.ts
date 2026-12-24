import { computed, untracked } from "nsh";
import type { Accessor } from "nsh";

import { formDraftScope } from "@/components/chat/formDrafts";
import { resolveFormDockMode, resolveFormsInChat } from "@/components/chat/formsInChat";
import { formatPathForDisplay } from "@/lib/directoryDisplay";
import { opencodeClient } from "@/lib/opencode/client";
import type { FormRequest, PermissionRequest } from "@/lib/opencode/model";
import { readWebSearchConsent } from "@/lib/opencode/websearch";
import type { RecoveredQuestion } from "@/sync/recoverable-questions";
import { watchRequestReveal } from "@/sync/request-reveal";
import { useUIStore } from "@/stores/useUIStore";

import { livePermissionActions, livePermissionShortcuts, pendingPermissions } from "../../chat/contracts/permission";
import { select } from "../../state/bind";
import { getRuntimeKey } from "../../state/runtime-switch";
import type { FloatingPanelClearance } from "../../ui/composer-floating-panel";
import type { FormCardProps } from "../../ui/form-card";
import type { FormDockProps } from "../../ui/form-dock";
import type { PermissionDockProps } from "../../ui/permission-dock";
import { permissionRequestOf } from "../btw/btw-requests";
import { filesystemHome } from "../../sources/filesystem-home";
import { chatActionUnavailable } from "../connection/action-availability";
import { liveForms } from "./live-forms";
import { liveSourceCommands } from "./permission-source";

type Prepare = (id: string, directory: string) => Promise<() => void>;

export type ChatRequestsInput = {
  sessionId: () => string | null;
  directory: () => string;
  transcriptShown?: () => boolean;
  readingHistory?: () => boolean;
  onClearanceChange?: (panel: "permission" | "form", clearance: FloatingPanelClearance | null) => void;
};

export type ChatRequests = {
  permissions: Accessor<readonly PermissionRequest[]>;
  forms: () => readonly FormRequest[];
  recovered: () => readonly RecoveredQuestion[];
  permissionDock: Omit<PermissionDockProps, "sessionId" | "directory" | "hidden">;
  formDock: Omit<FormDockProps, "sessionId" | "directory" | "hidden">;
  formsInChat: Accessor<boolean>;
  formCard: (form: FormRequest) => Omit<FormCardProps, "form" | "recovered" | "directory" | "inChat" | "testID">;
  held: () => boolean;
  asking: () => boolean;
  waitingOnSend: () => { permissions: readonly PermissionRequest[]; forms: readonly FormRequest[] };
  prepareReplies: (prepare: Prepare) => () => void;
};

export function createChatRequests(input: ChatRequestsInput): ChatRequests {
  let prepare: Prepare | null = null;
  const questionsInChat = select(useUIStore, (state) => state.questionsInChat);
  const formsInChat = computed(() => resolveFormsInChat({
    questionsInChat: questionsInChat(), pinned: false, transcriptShown: input.transcriptShown?.() ?? false,
  }));
  const { dock: formDock, childPermissions, refreshPermissions, sendDismissable, ownForms } = liveForms(input.sessionId, input.directory, () => prepare, {
    get mode() { return resolveFormDockMode(formsInChat(), input.readingHistory?.() ?? false); },
    onClearanceChange: (clearance) => input.onClearanceChange?.("form", clearance),
  });
  const permissionActions = livePermissionActions();
  const shortcutsOf = livePermissionShortcuts();
  const ownAsks = () => pendingPermissions().items.filter((ask) => ask.session === input.sessionId());
  const permissions = computed(() => [...ownAsks().map(permissionRequestOf), ...childPermissions()]);
  const sourceCommand = liveSourceCommands(permissions, input.directory);
  const forms = () => formDock.forms ?? [];

  const respond = async (permission: PermissionRequest, reply: "once" | "always" | "reject", note?: string) => {
    if (!untracked(permissions).some((item) => item.id === permission.id && item.sessionID === permission.sessionID)) return;
    if (permission.sessionID !== input.sessionId()) {
      try {
        await opencodeClient.replyToPermission(permission.sessionID, permission.id, reply, { directory: input.directory(), message: note });
      } finally {
        refreshPermissions();
      }
      return;
    }
    const action = untracked(() => permissionActions(permission.sessionID, permission.id));
    if (!action) return;
    if (action.disabled) throw new Error("Permission response is unavailable");
    await action.respond(reply, note);
  };

  return {
    permissions,
    forms,
    recovered: () => formDock.recovered ?? [],
    formDock,
    permissionDock: {
      get permissions() { return permissions(); },
      get offline() { return chatActionUnavailable(); },
      isFromSubagent: (id) => id !== input.sessionId(),
      subscribeReveal: watchRequestReveal,
      onClearanceChange: (clearance) => input.onClearanceChange?.("permission", clearance),
      shortcutHints: (permission) => {
        const { once, always, reject } = shortcutsOf(permission.action, permission.save ?? []);
        return { permission_allow_once: once, permission_allow_always: always, permission_deny: reject };
      },
      respond,
      sourceCommand,
      displayPath: (path) => formatPathForDisplay(path, filesystemHome()?.home),
      testID: "composer-live-permission",
    },
    formsInChat,
    formCard: (form) => ({
      consent: readWebSearchConsent(form),
      isFromSubagent: formDock.isFromSubagent?.(form.sessionID),
      get offline() { return chatActionUnavailable(); },
      drafts: formDock.drafts && {
        ...formDock.drafts,
        scope: (request, directory) => formDraftScope(request, directory, getRuntimeKey()),
      },
      replyToForm: formDock.replyToForm,
      cancelForm: formDock.cancelForm,
      sendRecoveredFormAnswer: formDock.sendRecoveredFormAnswer,
      cancelRecoveredForm: formDock.cancelRecoveredForm,
      failureOf: formDock.failureOf,
    }),
    held: () => ownAsks().length > 0 || ownForms().length > 0,
    asking: () => permissions().length > 0 || forms().length > 0,
    waitingOnSend: () => {
      const ids = sendDismissable();
      return { permissions: permissions().filter((ask) => ids.has(ask.sessionID)), forms: forms().filter((form) => ids.has(form.sessionID)) };
    },
    prepareReplies: (next) => {
      prepare = next;
      return () => { if (prepare === next) prepare = null; };
    },
  };
}
