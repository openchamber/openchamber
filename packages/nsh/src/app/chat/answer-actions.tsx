import { Clipboard, computed, signal, untracked, type Accessor } from "nsh";

import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { getContextObligatoryMessages } from "@/lib/contextObligatoryMessages";
import { traitsOf } from "@/lib/locations/traits";
import { useRemoteCatalogDirectory } from "@/lib/locations/useRemoteCatalogDirectory";
import { MULTIRUN_EXECUTION_FORK_PROMPT_META_TEXT } from "@/lib/messages/executionMeta";
import { isMiniChatWindow } from "@/lib/miniChatWindow";
import { getMultiRunIdentity } from "@/lib/multirun/identity";
import { ConversationRevertRefused } from "@/lib/opencode/conversation-revert";
import type { Session } from "@/lib/opencode/model";
import type { ProjectRef } from "@/lib/projectContextApi";
import { isReviewSession } from "@/lib/sessionReviewMetadata";
import { useGitStore, useIsGitRepo } from "@/stores/useGitStore";
import { useSnippetsStore } from "@/stores/useSnippetsStore";
import { useUIStore } from "@/stores/useUIStore";

import { isLinkIdentifier } from "../../chat/message-focus";
import { useProjectContextStore } from "../../chat/project-context";
import { phoneSurface } from "../../host/phone-surface";
import { t } from "../../lib/i18n";
import { formatMessageTimestamp } from "../../lib/timeFormat";
import { useAssistantPlanActions } from "../../ported/components/chat/message/body/useAssistantPlanActions";
import { nativeSidebarLists } from "../../ported/components/session/sidebar/nativeSidebarLists";
import { memo } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { captureRuntimeInstance, getRuntimeApiBaseUrl } from "../../state/runtime-switch";
import { TranscriptRowActions } from "../../ui/assistant-turn-action-buttons";
import { copyMessageLink } from "../../ui/copy-message-link-button";
import type { ForkSessionExecution } from "../../ui/fork-session-dialog";
import { plainToast, toast } from "../../ui/toast";
import { openParallelComposer } from "../composer/parallel-run";
import { answerRunActions } from "../multirun/real-modules";
import { createActionText, type ActionRow } from "./action-text";
import { createAnswerImage } from "./answer-image";
import { hasActionText } from "./chat-column-model";
import type { ChatColumnState } from "./chat-column-state";
import { answerForkProject, type ChatData } from "./chat-data";
import { createChatReadAloud } from "./chat-read-aloud";
import type { ChatColumnProps } from "./ChatColumn";
import { closeWhenLeft } from "./close-when-left";
import type { RowScope } from "./kept-chats";
import type { createMessageImage } from "./message-image";
import { createPinAt } from "./message-pin";
import type { createMessageSelection } from "./message-selection";
import { pendingSteerOf } from "./pending-steer";
import { REVERT_REFUSALS } from "./revert-failure";
import { createForkAt, createRunRewind } from "./run-rewind";

export function createAnswerActions(chat: ChatColumnState, props: ChatColumnProps & { data: ChatData }, { messageImage, selection }: { messageImage: ReturnType<typeof createMessageImage>; selection: ReturnType<typeof createMessageSelection> }) {
  const { data, opened, entry, working, transcript, loaded, record, promptReadOnly, promptSession, timeFormat } = chat;

  const actionScope = () => {
    const { sessionId, directory } = props;
    const actions = data.messageActions;
    if (!sessionId || !directory || !actions || opened() !== sessionId) return null;
    const runtimeIsCurrent = captureRuntimeInstance();
    const runtimeBase = getRuntimeApiBaseUrl();
    return { sessionId, directory, actions, isCurrent: () => runtimeIsCurrent()
      && getRuntimeApiBaseUrl() === runtimeBase && props.sessionId === sessionId
      && props.directory === directory && entry.sessionId() === sessionId };
  };
  const forkFromTimeline = async (sessionId: string, messageId: string) => {
    const scope = actionScope();
    if (!scope || scope.sessionId !== sessionId) return;
    const fork = await scope.actions.fork(scope.sessionId, messageId, scope.directory, false, scope.isCurrent);
    if (fork && scope.isCurrent()) props.openSession(fork.id, fork.directory || scope.directory);
  };
  const answerFork = signal<{ scope: NonNullable<ReturnType<typeof actionScope>>; text: string; projectDirectory: string | null } | null>(null);
  const answerPlan = signal<{ scope: NonNullable<ReturnType<typeof actionScope>>; project: ProjectRef; text: string } | null>(null);
  const answerComparison = signal<{
    scope: NonNullable<ReturnType<typeof actionScope>>;
    session: Session;
    turnId: string;
  } | null>(null);
  const comparisonFirstPrompt = signal<{ messageId: string } | { error: unknown } | null | undefined>(undefined);
  const canUseProjectPlanActions = () => !phoneSurface() && !isMiniChatWindow();
  const planActions = useHook(() => {
    const target = answerPlan();
    return useAssistantPlanActions({
      assistantPlanText: target?.text ?? "",
      currentProjectRef: target?.project ?? null,
      createPlan: useProjectContextStore.getState().createPlan,
      onSaved: () => {
        if (answerPlan() === target) answerPlan.set(null);
      },
    });
  });
  closeWhenLeft(answerPlan);
  closeWhenLeft(answerComparison);
  const reverting = signal(false);
  const revertTo = async (messageId: string, files: boolean) => {
    const scope = actionScope();
    const revert = scope?.actions.revert;
    if (!scope || !revert || reverting()) return false;
    reverting.set(true);
    try {
      const result = await revert(scope.sessionId, messageId, scope.directory, files, working(), scope.isCurrent);
      if (scope.isCurrent() && result.filesUnchanged) plainToast.warning(t("chat.revert.toast.filesUnchanged"));
      return true;
    } catch (error) {
      if (scope.isCurrent()) plainToast.error(t(error instanceof ConversationRevertRefused ? REVERT_REFUSALS[error.reason] : "chat.revert.toast.failed"));
      return false;
    } finally {
      reverting.set(false);
    }
  };
  const answerForkPending = signal(false);
  const answerForkCatalog = useHook(() => useRemoteCatalogDirectory(answerFork()?.scope.directory ?? null));
  const answerForkIsGitRepo = useHook(() => useIsGitRepo(answerFork()?.projectDirectory ?? null));
  closeWhenLeft(answerFork);
  const startFromAnswer = async (execution: ForkSessionExecution) => {
    const dialog = answerFork();
    const start = dialog?.scope.actions.startFromAnswer;
    if (!dialog || !start || !dialog.scope.isCurrent() || answerForkPending()) return;
    const scope = dialog.scope;
    answerForkPending.set(true);
    try {
      const session = await start(scope.sessionId, dialog.text, scope.directory, execution, scope.isCurrent);
      if (session && scope.isCurrent()) props.openSession(session.id, session.directory || scope.directory);
      if (answerFork() === dialog) answerFork.set(null);
    } catch {
      if (scope.isCurrent()) toast.error(t("rightSidebar.contextNotesTodo.toast.createSessionFailed"));
    } finally {
      answerForkPending.set(false);
    }
  };
  const { readText: readActionText, readTexts } = createActionText(transcript);
  const answerImage = createAnswerImage(messageImage, actionScope, readTexts);
  const readAloud = createChatReadAloud({
    sessionId: () => props.sessionId, directory: () => props.directory, rows: transcript.rows, lastMessageId: () => transcript.lastConversationMessage()?.id,
    loaded: () => loaded() && transcript.session()?.id === props.sessionId, working, scope: actionScope, readText: (scope, row) => readActionText(scope, row),
  });
  const withText = async (row: ActionRow, useText: (text: string) => Promise<void> | void, errorMessage: () => string, wholeTurn = false) => {
    const scope = actionScope();
    if (!scope) return;
    try {
      const text = await readActionText(scope, row, wholeTurn);
      if (!scope.isCurrent()) return;
      if (text) await useText(text);
      else toast.error(errorMessage());
    } catch {
      if (scope.isCurrent()) toast.error(errorMessage());
    }
  };
  const openAnswerComparison = async (turnId: string) => {
    const scope = actionScope();
    if (!scope) return;
    const failure = () => toast.error(t("multirun.ask.failed"));
    try {
      const session = scope.actions.readSession
        ? await scope.actions.readSession(scope.sessionId, scope.directory)
        : record();
      if (!scope.isCurrent()) return;
      if (!session) {
        failure();
        return;
      }
      const identity = getMultiRunIdentity(session);
      if (identity) {
        useUIStore.getState().setRunOverviewKey(identity.key);
        return;
      }
      const target = { scope, session, turnId };
      comparisonFirstPrompt.set(undefined);
      answerComparison.set(target);
      const firstPrompt = await answerRunActions.loadLaneFirstPrompt(session.id, session.directory).catch((error: unknown) => ({ error }));
      if (scope.isCurrent() && answerComparison() === target) comparisonFirstPrompt.set(firstPrompt);
    } catch {
      if (scope.isCurrent()) failure();
    }
  };
  const pins = memo(() => {
    if (!data.messageActions) return new Set<string>();
    const session = record() ?? nativeSidebarLists().sessions.find(({ id }) => id === props.sessionId);
    return new Set(getContextObligatoryMessages(session).map(({ id }) => id));
  });
  const forkAt = createForkAt(actionScope, (id, directory) => props.openSession(id, directory));
  const runRewind = createRunRewind({
    allowed: () => Boolean(data.messageActions) && !promptReadOnly() && !isReviewSession(promptSession()),
    canRevert: Boolean(data.messageActions?.revert), revertTo, forkAt,
  });
  const pinAt = createPinAt(actionScope);
  const renderActions = (chat: RowScope) => (row: Accessor<ActionRow>, visible: Accessor<boolean>) => {
    const available = computed(() => {
      const message = row();
      return Boolean(chat.directory() && chat.sessionId()) && (message.kind !== "user" || hasActionText(message) || message.files.length > 0);
    });
    const prompt = untracked(row).kind === "user";
    const waiting = () => {
      const message = row();
      return message.kind === "user" && Boolean(message.steering);
    };
    const hasText = computed(() => hasActionText(row()));
    const locked = computed(() => waiting() || chat.promptReadOnly());
    const review = computed(() => isReviewSession(chat.promptSession()));
    const showBranchExtras = () => !prompt && canUseProjectPlanActions() && !review();
    const planProject = () => !prompt && canUseProjectPlanActions() && !review()
      ? answerForkProject(chat.sessionId() ?? "", chat.directory() ?? "")
      : null;
    const answerTime = () => {
      const message = row();
      return message.kind === "footer" && message.timestamp > 0 ? () => formatMessageTimestamp(message.timestamp, timeFormat()) : undefined;
    };
    const speech = () => {
      const message = row();
      return message.kind === "footer" && !isMiniChatWindow() ? readAloud(message) : undefined;
    };
    const pinned = () => chat.pins().has(row().messageId);
    return () => (available() ? <TranscriptRowActions
      prompt={prompt}
      timestamp={prompt && !waiting() && row().created > 0 ? formatMessageTimestamp(row().created, timeFormat()) : undefined}
      answerTimestamp={answerTime()}
      visible={visible()}
      selected={chat.selecting() ? false : null}
      onSelect={isMiniChatWindow() ? undefined : () => selection.begin(prompt ? { kind: "prompt", messageId: row().messageId } : { kind: "answer", turnId: row().turnId })}
      copyIdentity={JSON.stringify([chat.sessionId(), chat.directory(), row().messageId])}
      onCopy={hasText() ? async (inline) => {
        const scope = actionScope();
        if (!scope) return false;
        try {
          const text = await readActionText(scope, row(), true);
          if (!text || !scope.isCurrent()) return false;
          const result = prompt ? await Clipboard.writeText(text)
            : await Clipboard.write((await import("./answer-copy")).answerClipboardItem(text, useUIStore.getState().copyMessagesAsPlainText));
          if (!scope.isCurrent()) return false;
          if (result === "failed") throw new Error("Clipboard write failed");
          if (!inline) (prompt ? plainToast : toast).success(t("chat.messageBody.toast.copied"));
          return true;
        } catch {
          if (scope.isCurrent()) toast.error(t("chat.messageSelection.toast.copyFailed"));
          return false;
        }
      } : undefined}
      onCopyLink={!prompt && isLinkIdentifier(chat.sessionId() ?? "") && isLinkIdentifier(row().messageId) ? () => {
        const scope = actionScope();
        if (scope) void copyMessageLink(scope.sessionId, row().messageId);
      } : undefined}
      image={prompt || isMiniChatWindow() ? undefined : answerImage(row)}
      planProjectAvailable={Boolean(planProject())}
      onSaveAsPlan={!prompt && canUseProjectPlanActions() && !review() ? () => {
        const scope = actionScope();
        const project = planProject();
        if (!scope || !project) return;
        void withText(row(), (text) => {
          if (scope.isCurrent()) answerPlan.set({ scope, project: { id: project.id, path: project.path }, text });
        }, () => t("chat.messageBody.toast.savePlanFailed"));
      } : undefined}
      onAskOtherModels={showBranchExtras() && !row().turnId.startsWith("head:") ? () => void openAnswerComparison(row().turnId) : undefined}
      onMultiRun={showBranchExtras() ? () => void withText(
        row(), (text) => openParallelComposer(`${MULTIRUN_EXECUTION_FORK_PROMPT_META_TEXT}\n\n${text}`),
        () => t("rightSidebar.contextNotesTodo.toast.createSessionFailed"),
      ) : undefined}
      onSnippet={prompt && hasText() ? () => void withText(row(), (content) => { useSnippetsStore.getState().openQuickCreate({ content }); },
        () => t("settings.snippets.page.toast.saveFailed")) : undefined}
      pinned={pinned()} readAloud={speech()}
      onPin={row().created > 0 && !locked() && (prompt || hasText()) ? () => pinAt(row(), !pinned()) : undefined}
      steer={waiting() && !isMiniChatWindow() ? pendingSteerOf(chat.sessionId(), chat.directory(), row().messageId) : undefined}
      onRevert={prompt && !locked() && !review() && data.messageActions?.revert
        ? (files) => void revertTo(row().messageId, files) : undefined}
      onFork={!locked() && !review() && !(prompt && isMiniChatWindow()) ? () => forkAt(row().messageId, !prompt) : undefined}
      onStartFromAnswer={!prompt && !isMiniChatWindow() && !chat.promptReadOnly() && !review() && data.messageActions?.startFromAnswer
        ? () => {
          const scope = actionScope();
          if (!scope || answerForkPending()) return;
          void withText(row(), (text) => {
            if (!scope.isCurrent() || answerForkPending()) return;
            const project = answerForkProject(scope.sessionId, scope.directory);
            const projectDirectory = project && !traitsOf(scope.directory).isolated && !traitsOf(project.path).isolated ? project.path : null;
            answerFork.set({ scope, text, projectDirectory });
            const git = getRegisteredRuntimeAPIs()?.git;
            if (git && projectDirectory) void useGitStore.getState().ensureStatus(projectDirectory, git);
          }, () => t("rightSidebar.contextNotesTodo.toast.createSessionFailed"));
        } : undefined}
    /> : null);
  };

  return {
    pins, runRewind, renderActions, reverting, actionScope, answerFork, answerForkCatalog, answerForkIsGitRepo, answerForkPending,
    startFromAnswer, answerPlan, planActions, answerComparison, comparisonFirstPrompt, forkFromTimeline, revertTo,
  };
}

export type AnswerActions = ReturnType<typeof createAnswerActions>;
