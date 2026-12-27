import { opencodeClient } from "@/lib/opencode/client";
import { ascendingId } from "@/lib/opencode/ids";
import type { FormRequest } from "@/lib/opencode/model";
import type { ChatDraftIdentity } from "@/lib/chatDraftPersistence";
import type { InlineCommentDraftTarget } from "@/stores/useInlineCommentDraftStore";
import type { QueuedMessage, QueuedMessageSendConfig } from "@/stores/messageQueueStore";
import { useConfigStore } from "@/stores/useConfigStore";
import { commitStagedRevert, deferQuestionsAfterSend, waitForConnectionOrThrow, waitForPendingRevert } from "@/sync/session-actions";
import { prepareUserMessageResume } from "@/sync/user-message-resume";

import type { createLiveDrafts } from "../../chat/live-drafts";
import { t } from "../../lib/i18n";
import { captureRuntimeInstance, getRuntimeApiBaseUrl, getRuntimeKey } from "../../state/runtime-switch";
import type { ComposerMessage } from "../../ui/composer/Composer";
import { toast } from "../../ui/toast";
import { goalOfSend, takeArmedGoal } from "../goals/armed-goal";
import type { ComposerChoices } from "./composer-choices";
import { takeComposerContext } from "./composer-context";
import { deliverMessage } from "./deliver-message";
import { holdPendingParts, takePendingParts } from "./held-parts";
import { prepareMentionAttachments } from "./mention-attachments";
import { splitModel } from "./send-parts";
import { promptFiles } from "./prompt-files";
import { trackSend } from "./unconfirmed-sends";

export type ComposerTargets = {
  draftIdentity: () => ChatDraftIdentity | null;
  inlineTarget: () => InlineCommentDraftTarget | null;
  referenceTarget: () => ChatDraftIdentity | null;
};

export type SessionPromptHost = ComposerTargets & {
  drafts: ReturnType<typeof createLiveDrafts>;
  choices: ComposerChoices;
  sessionKey: (id: string) => string;
  directory: () => string;
  mailbox: string | null;
  recordHistory: (runtimeKey: string, sessionId: string, directory: string, text: string, attachments: ComposerMessage["attachments"]) => void;
  sendFailureReporter: () => (error: Error, hasAttachments: boolean) => void;
  giveBack: (messages: readonly QueuedMessage[]) => void;
  onSent: (result: { sessionId: string; started: boolean; directory: string }) => void;
};

export type QueuedSend = {
  take: () => Promise<QueuedMessage[]>;
  sendConfig?: QueuedMessageSendConfig;
};

export type PromptOptions = { delivery?: "steer"; queued?: QueuedSend; deferred?: readonly FormRequest[] };

const hasMessage = (message: ComposerMessage) => Boolean(message.text.trim()) || message.attachments.length > 0;
const NOTHING: ComposerMessage = { text: "", attachments: [] };

export function runtimeGuard() {
  const sameRuntime = captureRuntimeInstance();
  const base = getRuntimeApiBaseUrl();
  const isCurrent = () => sameRuntime() && getRuntimeApiBaseUrl() === base;
  const assertRuntime = () => {
    if (!isCurrent()) throw new Error("Runtime changed before sending");
  };
  return { isCurrent, assertRuntime };
}

const queuedPicks = (config: QueuedMessageSendConfig) => ({
  agent: config.keepSessionAgent ? null : config.agent ?? null,
  model: config.keepSessionModel ? null : `${config.providerID}/${config.modelID}`,
  variant: config.keepSessionModel ? null : config.variant ?? null,
});

export function createSessionPrompt(host: SessionPromptHost) {
  const { drafts, choices } = host;

  const shell = (id: string, message: ComposerMessage): void => {
    const sendKey = host.sessionKey(id);
    const { token, owner } = drafts.sentAlongside(sendKey);
    const unconfirmed = trackSend(host.draftIdentity(), message);
    const reportSendFailure = host.sendFailureReporter();
    const directory = host.directory();
    const { assertRuntime } = runtimeGuard();
    void waitForPendingRevert(id, directory)
      .then(async () => {
        assertRuntime();
        await unconfirmed?.progress.requestLeaving();
        await commitStagedRevert(id, directory);
        assertRuntime();
        await opencodeClient.shellSession({ runtimeKey: getRuntimeKey(), sessionId: id, directory: directory || null, command: message.text });
        assertRuntime();
      })
      .then(() => {
        host.onSent({ sessionId: id, started: false, directory });
      })
      .catch((error: Error) => {
        if (!drafts.failed(sendKey, message, null, token, owner)) return;
        reportSendFailure(error, message.attachments.length > 0);
      })
      .finally(() => {
        drafts.settled(owner, token);
        unconfirmed?.settle();
      });
  };

  const prompt = (id: string, typed: ComposerMessage | null, options: PromptOptions = {}): void => {
    const { agents } = useConfigStore.getState();
    const agentNames = agents.map((agent) => agent.name);
    const reportSendFailure = host.sendFailureReporter();
    const message = typed ?? NOTHING;
    const sendKey = host.sessionKey(id);
    const sending = typed ? drafts.sentAlongside(sendKey) : null;
    const identity = host.draftIdentity();
    const unconfirmed = typed ? trackSend(identity, typed) : null;
    const picks = { ...choices.picks(id), ...(!typed && options.queued?.sendConfig && queuedPicks(options.queued.sendConfig)) };
    const shown = choices.shown();
    const model = splitModel(shown.model);
    const shownModel = !typed && options.queued?.sendConfig ? options.queued.sendConfig : model;
    const fallback = typed && model ? { ...model, variant: shown.variant } : null;
    const directory = host.directory();
    const context = takeComposerContext(typed ? host.inlineTarget() : null, typed ? host.referenceTarget() : null, message.text);
    const synthetic = typed ? takePendingParts(host.mailbox) : [];
    const { isCurrent, assertRuntime } = runtimeGuard();
    const armed = typed ? takeArmedGoal(message.text, isCurrent) : null;
    const resume = prepareUserMessageResume(id, context.runtimeKey);
    let taken: QueuedMessage[] = [];
    let takeFailed = false;
    const send = async () => {
      const files = await promptFiles(message.attachments, directory, isCurrent);
      assertRuntime();
      await waitForConnectionOrThrow();
      assertRuntime();
      await waitForPendingRevert(id, directory);
      assertRuntime();
      files.push(...await prepareMentionAttachments(message, directory, agentNames, assertRuntime));
      assertRuntime();
      if (options.queued) {
        taken = await options.queued.take().catch((error: Error) => {
          takeFailed = true;
          throw error;
        });
        taken = taken.map((item) => ({ ...item, context: item.context?.map((part) => (part.kind === "synthetic" ? { ...part, id: part.id ?? ascendingId("msg") } : part)) }));
        assertRuntime();
        if (!typed && taken.length === 0) return false;
      }
      if (typed) host.recordHistory(context.runtimeKey, id, directory, message.text, message.attachments);
      const queuedGoal = taken.find((item) => item.goal)?.goal;
      const goal = queuedGoal ? goalOfSend(queuedGoal, isCurrent) : null;
      if (goal) armed?.restore(identity);
      const text = [...taken.map((item) => item.text), message.text].filter((part) => part.trim()).join("\n\n");
      if (goal) await goal.save(text, id, directory);
      else if (armed) await armed.save(id, directory);
      assertRuntime();
      const notes = (goal ?? armed)?.synthetic ?? [];
      const route = await deliverMessage({
        context, isCurrent, assertRuntime, sessionId: id, directory: directory || null, text: message.text, confirmedMentions: message.confirmedMentions, agents, shownModel, fallback,
        files, queued: taken, picks, synthetic: [...synthetic, ...notes.map((note) => ({ text: note }))], delivery: options.delivery, unconfirmed,
      });
      if (options.deferred?.length && isCurrent()) void deferQuestionsAfterSend(options.deferred, { route, sessionId: id });
      return true;
    };
    void send()
      .then((sent) => {
        if (!sent) return;
        if (typed) choices.sent(id, picks.revision);
        context.recordLinks(id, directory, false);
        void resume().catch((error: Error) => console.warn("[composer] the session was not restored", error));
        host.onSent({ sessionId: id, started: false, directory });
      })
      .catch((error: Error) => {
        armed?.restore(identity);
        host.giveBack(taken);
        const restored = sending ? drafts.failed(sendKey, message, null, sending.token, sending.owner) : null;
        if (sending && !restored) return;
        if (takeFailed) {
          console.warn("[queue] queued messages were not taken for sending", error);
          toast.error(t("chat.queuedMessage.toast.takeFailed"));
        } else reportSendFailure(error, message.attachments.length > 0 || taken.some((item) => item.attachments?.length));
        holdPendingParts(identity, synthetic);
        context.restore(null, restored !== null && !hasMessage(restored));
      })
      .finally(() => {
        if (sending) drafts.settled(sending.owner, sending.token);
        unconfirmed?.settle();
      });
  };

  return { shell, prompt };
}
