import { cleanup, computed, effect, untracked } from "nsh";

import { readQueuedContext } from "@/components/chat/composer/queuedContext";
import { withComposerReferences } from "@/components/chat/composer/composerReferences";
import { readLinkedReferences, useLinkedReferenceDrafts } from "@/components/chat/composer/linkedReferenceDrafts";
import { selectComposerQueue } from "@/components/chat/composer/submit/buildOutgoingMessage";
import { withMissingCitations } from "@/lib/attachmentIdentity";
import { withoutShareLinkKeys } from "@/lib/received-pages/link";
import type { ChatDraftIdentity } from "@/lib/chatDraftPersistence";
import { holdForDraft } from "@/stores/useHeldQueuedSendStore";
import { createMessageQueueTarget, getMessageQueueKey, useMessageQueueStore, type QueuedContextPart, type QueuedMessage, type QueuedMessageSendConfig } from "@/stores/messageQueueStore";
import { useConfigStore } from "@/stores/useConfigStore";
import { useInlineCommentDraftStore, type InlineCommentDraftTarget } from "@/stores/useInlineCommentDraftStore";
import { AttachmentPathSaveError, attachedFilesForModel } from "@/sync/model-attachment-paths";
import { prepareUserMessageResume } from "@/sync/user-message-resume";

import { t } from "../../lib/i18n";
import { select } from "../../state/bind";
import { getRuntimeKey } from "../../state/runtime-switch";
import type { ComposerMessage } from "../../ui/composer/Composer";
import { toast } from "../../ui/toast";
import { takeGoalArm } from "../goals/armed-goal";
import { storePicks, type StorePicks } from "./composer-choices";
import { contextItems, takeComposerContext } from "./composer-context";
import { holdPendingParts, takePendingParts } from "./held-parts";
import { MentionReadError, prepareMentionAttachments } from "./mention-attachments";
import { readOutgoingText } from "./outgoing-text";
import { promptFiles } from "./prompt-files";
import { composerFiles, queuedFile } from "./queued-files";
import { runtimeGuard, type ComposerTargets, type QueuedSend, type SessionPromptHost } from "./session-prompt";
import { trackSend } from "./unconfirmed-sends";

type Origin = { identity: ChatDraftIdentity | null; inline: InlineCommentDraftTarget | null; runtimeKey: string };

export type MessageQueueHost = ComposerTargets & Pick<SessionPromptHost, "drafts" | "choices" | "sessionKey"> & {
  sessionId: () => string | null;
  directory: () => string;
};

const store = () => useMessageQueueStore.getState();
const NONE: readonly QueuedMessage[] = [];

function sendConfigOf(picks: StorePicks): QueuedMessageSendConfig | undefined {
  const shown = picks.model === null ? storePicks() : picks;
  const slash = shown.model?.indexOf("/") ?? -1;
  if (!shown.model || slash <= 0) return undefined;
  const config: QueuedMessageSendConfig = {
    providerID: shown.model.slice(0, slash), modelID: shown.model.slice(slash + 1), agent: shown.agent ?? undefined, variant: shown.variant ?? undefined,
  };
  if (picks.model === null) config.keepSessionModel = true;
  if (picks.agent === null) config.keepSessionAgent = true;
  return config;
}

export function createMessageQueue(host: MessageQueueHost) {
  const { drafts, choices } = host;
  const target = computed(() => {
    const id = host.sessionId();
    return id ? createMessageQueueTarget(id, host.directory(), getRuntimeKey()) : null;
  });
  const queueKey = computed(() => {
    const current = target();
    return current ? getMessageQueueKey(current) : null;
  });
  const queues = select(useMessageQueueStore, (state) => state.queuedMessages);
  const followUp = select(useMessageQueueStore, (state) => state.followUpBehavior);
  const messages = (): readonly QueuedMessage[] => queues()[queueKey() ?? ""] ?? NONE;
  const sendable = () => selectComposerQueue(messages());

  let shown = new AbortController();
  effect(() => {
    void queueKey();
    shown.abort();
    shown = new AbortController();
  });
  cleanup(() => shown.abort());

  const origin = (): Origin => untracked(() => ({ identity: host.draftIdentity(), inline: host.inlineTarget(), runtimeKey: getRuntimeKey() }));

  const giveBack = ({ identity, inline, runtimeKey }: Origin, returned: readonly QueuedMessage[]) => {
    if (!identity) return;
    for (const queued of returned) {
      const attachments = composerFiles(queued.attachments ?? []);
      drafts.recover(identity, withMissingCitations(queued.content, attachments), [], attachments);
      const { synthetic, references, mentions, comments } = readQueuedContext(queued.context ?? []);
      if (inline) for (const comment of comments) useInlineCommentDraftStore.getState().restoreWrittenDraft({ ...inline, runtimeKey }, comment);
      if (references.length > 0) useLinkedReferenceDrafts.getState().set(withComposerReferences(readLinkedReferences(identity), references), identity);
      holdForDraft(identity, {
        goal: queued.goal ? { objective: queued.goal.objective ?? null } : null,
        synthetic: [...synthetic, ...mentions.map((mention) => ({ text: mention.contextText, synthetic: true as const }))],
      });
    }
  };

  let last: Promise<void> = Promise.resolve();
  const enqueue = (id: string, message: ComposerMessage): boolean => {
    const queue = target();
    const picks = choices.picks(id);
    const sendConfig = sendConfigOf(picks);
    if (!queue) return false;
    const { agents } = useConfigStore.getState();
    const agentNames = agents.map((agent) => agent.name);
    const from = origin();
    const sendKey = host.sessionKey(id);
    const { token, owner } = drafts.sentAlongside(sendKey);
    const unconfirmed = trackSend(from.identity, message);
    const context = takeComposerContext(from.inline, host.referenceTarget(), message.text);
    const pending = takePendingParts();
    const arm = takeGoalArm(message.text);
    const resume = prepareUserMessageResume(id, from.runtimeKey);
    const { isCurrent, assertRuntime } = runtimeGuard();
    const ahead = last;
    const add = async () => {
      const files = (await promptFiles(message.attachments, queue.directory, isCurrent)).map((file) => queuedFile(file, false));
      assertRuntime();
      const mentioned = await prepareMentionAttachments(message, queue.directory, agentNames, assertRuntime);
      files.push(...mentioned.map((file) => queuedFile(file, true)));
      const { text, agentMention, skills } = await readOutgoingText(message.text, message.confirmedMentions ?? [], queue.directory, agents);
      assertRuntime();
      const attachments = sendConfig ? await attachedFilesForModel({ providerID: sendConfig.providerID, modelID: sendConfig.modelID }, files, queue.directory, isCurrent) : files;
      const captured: QueuedContextPart[] = (await contextItems(context))
        .flatMap(({ text: part, metadata }) => metadata ? [{ kind: "context" as const, text: part, metadata }] : []);
      await ahead;
      assertRuntime();
      unconfirmed?.settle();
      await store().addToQueue(queue, {
        content: withoutShareLinkKeys(message.text.replace(/^\n+|\n+$/g, "")), text, agentMention, skills, attachments, sendConfig, goal: arm?.goal,
        context: [...captured, ...pending.map((part) => ({ kind: "synthetic" as const, text: part.text, id: part.id }))],
      });
    };
    const added = add().then(() => {
      choices.sent(id, picks.revision);
      context.recordLinks(id, queue.directory, false);
      void resume().catch((error: Error) => console.warn("[queue] the session was not restored", error));
    }).catch((error: Error) => {
      arm?.restore(from.identity);
      holdPendingParts(from.identity, pending);
      const restored = drafts.failed(sendKey, message, null, token, owner);
      context.restore(null, restored !== null && !restored.text.trim() && restored.attachments.length === 0);
      console.warn("[queue] a message was not queued", error);
      if (!isCurrent()) return;
      if (error instanceof AttachmentPathSaveError) toast.error(t("chat.chatInput.toast.textModelImageSaveFailed", { files: error.filenames.join(", ") }));
      else toast.error(error instanceof MentionReadError ? error.message : t("chat.queuedMessage.toast.queueFailed"));
    }).finally(() => {
      drafts.settled(owner, token);
      unconfirmed?.settle();
    });
    last = added;
    return true;
  };

  const edit = (messageId: string, then: () => void) => {
    const queue = target();
    if (!queue) return;
    const from = origin();
    void store().popToInput(queue, messageId, shown.signal).then((queued) => {
      if (!queued) return;
      giveBack(from, [queued]);
      then();
    }).catch((error: Error) => {
      console.warn("[queue] a queued message was not taken for editing", error);
      toast.error(t("chat.queuedMessage.toast.takeFailed"));
    });
  };

  const one = (messageId: string): QueuedSend | null => {
    const queue = target();
    if (!queue) return null;
    const pending = store().capturePendingQueueItem(queue, messageId, shown.signal);
    return {
      take: () => store().takeForSend(queue, messageId, pending),
      sendConfig: store().getQueueForTarget(queue).find((item) => item.id === messageId)?.sendConfig,
    };
  };

  const rest = (): QueuedSend | undefined => {
    const queue = target();
    const waiting = sendable();
    if (!queue || waiting.length === 0) return undefined;
    return { take: () => store().takeForSend(queue), sendConfig: waiting[0]?.sendConfig };
  };

  return { target, messages, sendable, followUp, enqueue, edit, one, rest, origin, giveBack, signal: () => shown.signal };
}
