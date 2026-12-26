import { computed, effect, untracked } from "nsh";
import { Transcript as NativeTranscript, type MessageShell, type PartShell } from "openchamber-native";
import { z } from "zod";

import { createParsedStatus, limitResetsAt } from "@/hooks/useAssistantStatus";
import { opencodeClient } from "@/lib/opencode/client";
import type { FormRequest, Part } from "@/lib/opencode/model";
import { selectMcpServersForDirectory, useMcpConfigStore } from "@/stores/useMcpConfigStore";
import { useGlobalBlockingRequestsStore } from "@/sync/global-blocking-requests";
import { formToolLink, formTurnHold, useRecoverableQuestionsStore } from "@/sync/recoverable-questions";

import { readToolState } from "../../chat/activity-summary";
import { t } from "../../lib/i18n";
import { select } from "../../state/bind";
import type { StatusRowContainerProps } from "../../ui/status-row-container";
import { toast } from "../../ui/toast";
import { openForms } from "../composer/open-forms";

type Model = { providerId: string; modelId: string };
export type ChatStatus = Pick<StatusRowContainerProps, "activeModel" | "working" | "backgroundWork">;

type StatusInput = {
  sessionId: () => string | null;
  directory: () => string | null;
  working: () => boolean;
  messages: () => readonly MessageShell[];
  sessionModel: () => Model | null;
  permissions: () => readonly { session: string }[];
};

const retrySchema = z.object({
  attempt: z.number(),
  at: z.number(),
  error: z.object({
    type: z.string(),
    message: z.string(),
    response: z.object({ body: z.string() }).nullish().transform((response) => response ?? undefined),
  }),
});
const compactionSchema = z.object({ role: z.literal("compaction"), status: z.string() });

const parsed = <T>(schema: z.ZodType<T>, text: string | null | undefined): T | null => {
  if (!text) return null;
  try {
    return schema.safeParse(JSON.parse(text)).data ?? null;
  } catch {
    return null;
  }
};

const partOf = (shell: PartShell, sessionID: string): Part | null => {
  const base = { id: shell.id, sessionID, messageID: shell.messageId };
  const time = { start: shell.started ?? 0, end: shell.live ? undefined : shell.ended ?? 0 };
  if (shell.kind === "reasoning") return { ...base, type: "reasoning", text: "", time };
  if (shell.kind === "text") return { ...base, type: "text", text: shell.live ? "…" : "", time };
  if (shell.kind !== "tool" || !shell.tool) return null;
  const tool = { ...base, type: "tool" as const, callID: shell.id, tool: shell.tool };
  if (shell.status !== "running" && shell.status !== "pending") {
    return { ...tool, state: { status: "completed", input: {}, output: "", time: { start: 0, end: 0 } } };
  }
  const { input = {}, metadata, raw } = readToolState((id) => NativeTranscript.toolState(id) ?? null, shell.id);
  return {
    ...tool,
    state: shell.status === "running"
      ? { status: "running", input, metadata, time: { start: shell.started ?? 0 } }
      : { status: "pending", input, raw: raw ?? "" },
  };
};

const modelOf = (message: MessageShell): Model | null =>
  message.providerId && message.modelId ? { providerId: message.providerId, modelId: message.modelId } : null;

const compactions = new WeakMap<MessageShell, z.infer<typeof compactionSchema> | null>();
const compactionOf = (message: MessageShell) => {
  if (message.role !== "notice") return null;
  const known = compactions.get(message);
  if (known !== undefined) return known;
  const compaction = parsed(compactionSchema, message.notice);
  compactions.set(message, compaction);
  return compaction;
};

export function statusSource(messages: readonly MessageShell[], sessionModel: Model | null) {
  const at = messages.findLastIndex((message) => message.role === "assistant");
  const after = messages.slice(at + 1);
  const compaction = messages.findLast((message) => compactionOf(message) !== null);
  if (at < 0) return { assistant: null, model: null };
  const assistant = messages[at];
  if (compaction && compactionOf(compaction)?.status === "running") return { assistant, model: null };
  const answered = assistant.completed != null && after.some((message) => message.role === "user" && !message.waiting);
  return { assistant, model: answered ? sessionModel : modelOf(assistant) };
}

type ReleasedForms = Parameters<typeof formTurnHold>[2];

export function formsHoldTurn(
  forms: readonly FormRequest[], messages: readonly MessageShell[], sessionID: string, released?: ReleasedForms,
): boolean {
  return forms.some((form) => {
    const link = formToolLink(form);
    const message = link && messages.find((item) => item.id === link.messageID);
    const parts = message?.parts.flatMap((shell) => partOf(shell, sessionID) ?? []);
    return formTurnHold(form, link ? { [link.messageID]: parts } : {}, released) !== "released";
  });
}

export function createAssistantStatus(input: StatusInput): () => ChatStatus {
  const mcpServers = select(useMcpConfigStore, (state) => selectMcpServersForDirectory(state, input.directory()));
  effect(() => {
    const directory = input.directory();
    untracked(() => void useMcpConfigStore.getState().loadMcpConfigs({ directory }));
  });
  const releasedForms = select(useRecoverableQuestionsStore, (state) => state.releasedForms);
  const blocking = select(useGlobalBlockingRequestsStore, (state) => state.bySession);

  const backgroundWork = () => {
    const sessionId = input.sessionId();
    if (!sessionId) return;
    opencodeClient.backgroundSessionWork(sessionId, input.directory()).catch(() => toast.error(t("chat.statusRow.background.failed")));
  };

  return computed(() => {
    const sessionId = input.sessionId();
    const messages = input.messages();
    const { assistant, model: activeModel } = statusSource(messages, input.sessionModel());
    if (!sessionId || !input.working()) return { activeModel };
    const forms = openForms();
    const held = input.permissions().some((ask) => ask.session === sessionId)
      || (forms?.sessionId === sessionId && formsHoldTurn(forms.forms, messages, sessionId, releasedForms()));
    if (held) return { activeModel };
    const parts = assistant?.parts.flatMap((shell) => partOf(shell, sessionId) ?? []) ?? [];
    const waitingCalls = new Set(blocking().get(sessionId)?.pages.map((page) => page.id));
    const { status, isGenericStatus, canBackground } = createParsedStatus(
      parts, `${sessionId}:${assistant?.id ?? ""}`, mcpServers().map(({ name }) => name), waitingCalls,
    );
    const retry = parsed(retrySchema, assistant?.retry);
    return {
      activeModel,
      backgroundWork,
      working: {
        isWorking: true, status, isGenericStatus, canBackground, isWaitingForPermission: false, abortActive: false,
        retryInfo: retry && { attempt: retry.attempt, next: retry.at, resetsAt: limitResetsAt(retry.error) },
      },
    };
  });
}
