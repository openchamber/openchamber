import { cleanup, effect, signal, View } from "nsh";
import type { JSX } from "nsh";

import type { useComposerRows as useReactComposerRows } from "@/components/chat/composer/input/useComposerRows";
import { agentLabel } from "@/lib/agentLabel";

import { t, template } from "../lib/i18n";
import { AutoReviewStrip } from "./auto-review-strip";
import { BackgroundShellsStrip } from "./background-shells-strip";
import { ComposerContextRows } from "./composer-context-rows";
import { ComposerStatusStrip } from "./composer-status-strip";
import { DraftAttachmentNotes } from "./draft-attachment-notes";
import { ExtensionWaitStrip } from "./extension-wait-strip";
import { MobileAgentButton } from "./mobile-agent-button";
import { MobileEffortButton } from "./mobile-effort-button";
import { MobileModelButton } from "./mobile-model-button";
import { ModelControls } from "./model-controls";
import { PullRequestWatchStrip } from "./pull-request-watch-strip";
import { QueuedMessagesStrip } from "./queued-messages-strip";
import { RevertedMessagesStrip } from "./reverted-messages-strip";
import { SessionDoneHintRow } from "./session-done-hint-row";
import { SessionFolderMissingRow } from "./session-folder-missing-row";
import { SessionGoalRow } from "./session-goal-row";
import { SessionReviewHintRow } from "./session-review-hint-row";
import { SessionSuggestionChip } from "./session-suggestion-chip";
import { SessionTrustPausedRow } from "./session-trust-paused-row";

type ReactDependencies = Parameters<typeof useReactComposerRows>[0];
export type ComposerRowsDependencies = Omit<ReactDependencies, "i18n" | "editorState"> & {
  editorState: { composerRef: { current: { focus: () => void } | null } };
  worktreeSetupPending?: boolean;
  sessionSuggestion?: string | null;
  testID?: string;
};
const creatingSessionDelayMs = 300;
const part = (id: string | undefined, name: string) => id ? `${id}-${name}` : undefined;

export type ComposerRows = {
  composerTopRows: JSX.Element;
  contextRows: JSX.Element;
  mobileModelAgentRow: JSX.Element;
};

export function useComposerRows(deps: ComposerRowsDependencies): ComposerRows {
  const creatingShown = signal(false);
  const sessionId = () => deps.sessionScope.currentSessionId;
  const folder = () => deps.sessionScope.currentSessionDirectoryForSync ?? deps.sessionScope.currentDirectory;
  const isMobile = () => deps.preferences.isMobile;
  const btw = () => deps.sessionScope.isBtwActive;
  const drafting = () => deps.sessionScope.newSessionDraftOpen;
  const existingSession = () => !btw() && !drafting();
  const worktreePending = () => !btw() && deps.worktreeSetupPending === true;
  const creating = () => Boolean(deps.sendAvailability.pendingFirstSend && !deps.sendAvailability.pendingFirstSend.sessionCreated && !worktreePending());
  const folderMissing = () => Boolean(existingSession() && deps.sessionScope.sessionFolder.missing && sessionId() && deps.sessionScope.currentSessionDirectoryForSync);
  const trustPaused = () => !folderMissing() && !btw() ? deps.sessionScope.trustPausedDirectory : null;
  const showDraftTarget = () => deps.draftTarget.showDraftTargetSelectors;
  let focusFrame: number | undefined;
  cleanup(() => { if (focusFrame !== undefined) cancelAnimationFrame(focusFrame); });
  const apply = (text: string) => {
    deps.draftText.setMessage(text);
    if (isMobile() && !deps.mobileShell.mobileComposerExpanded) {
      deps.mobileShell.mobileShell.expand();
    } else {
      if (focusFrame !== undefined) cancelAnimationFrame(focusFrame);
      focusFrame = requestAnimationFrame(() => {
        focusFrame = undefined;
        deps.editorState.composerRef.current?.focus();
      });
    }
  };
  effect(() => {
    if (!creating()) {
      creatingShown.set(false);
      return;
    }
    const timeout = setTimeout(() => creatingShown.set(true), creatingSessionDelayMs);
    return () => clearTimeout(timeout);
  });

  const hiddenSuggestion = () => deps.sendAvailability.hasContent || drafting() || btw()
    || deps.sessionScope.isBtwPanelVisible || deps.queueState.queuedMessages.length > 0 || deps.sessionScope.hasPendingForm;

  const agentStatus = () => {
    const { promptAgent, recordedAgent, pickedAgent, reconcilingAgent, routedByAuto, catalog } = deps.selection.agentStatus;
    if (!deps.showAgentStatus || deps.sessionScope.inputMode !== "normal" || !promptAgent || !recordedAgent
      || promptAgent === recordedAgent || reconcilingAgent) return null;
    const queuesFollowUp = deps.queueState.followUpBehavior === "queue" && !btw()
      && deps.sendAvailability.hasContent && !deps.sendAvailability.isPageWaiting && !deps.isLocalPrompt
      && (deps.sessionLifecycle.currentSessionPhase !== "idle" || deps.sessionLifecycle.autoReviewRunning);
    if (queuesFollowUp && !(pickedAgent === promptAgent && deps.selection.currentProviderId && deps.selection.currentModelId)) return null;
    const agent = agentLabel(catalog.find((entry) => entry.name === promptAgent) ?? { name: promptAgent, displayName: "" }, template);
    return t(routedByAuto ? "chat.chatInput.agentStatus.selected" : "chat.chatInput.agentStatus.nextMessage", { agent });
  };

  return {
    get contextRows() {
      return deps.inlineContext.hasDrafts ? (
        <ComposerContextRows draftTarget={deps.inlineContext.inlineDraftTarget} isMobile={isMobile()}
          onOpenAttachment={deps.referenceActions.openAttachmentByName} surfaceActive={deps.props.active ?? true} />
      ) : null;
    },
    get composerTopRows() {
      const id = sessionId();
      const path = folder();
      const paused = trustPaused();
      const missingPath = deps.sessionScope.currentSessionDirectoryForSync;
      const machine = deps.draftTarget.unavailableDraftMachine;
      const status = agentStatus();
      const hasMissing = folderMissing() && id && missingPath;
      const showSetup = worktreePending();
      const showCreating = creating() && creatingShown();
      const waitingForSpace = showDraftTarget() && deps.draftTarget.messageWaitsForSpace;
      const unavailable = showDraftTarget() && machine !== null;
      if (!(hasMissing || paused || showSetup || showCreating || waitingForSpace || unavailable || !btw() || status)) return null;
      return (
        <>
          {hasMissing ? <SessionFolderMissingRow sessionId={id} directory={missingPath} busy={deps.sessionLifecycle.sessionPhase !== "idle"} /> : null}
          {paused ? <SessionTrustPausedRow directory={paused} /> : null}
          {showSetup ? <ComposerStatusStrip testID={part(deps.testID, "setup")} icon="loader-4" spin text={t("chat.worktreeSetup.running")} /> : null}
          {showCreating ? <ComposerStatusStrip testID={part(deps.testID, "creating")} icon="loader-4" spin text={t("chat.draft.creatingSession")} /> : null}
          {waitingForSpace ? <ComposerStatusStrip testID={part(deps.testID, "space-wait")} icon="time" text={t("spaces.draft.queued")} /> : null}
          {drafting() && !id && !btw() ? <DraftAttachmentNotes /> : null}
          {unavailable ? <ComposerStatusStrip testID={part(deps.testID, "machine")} icon="alert" text={t("chat.chatInput.machines.unavailable", { machine })} /> : null}
          {!btw() ? <SessionGoalRow sessionId={id} directory={path} /> : null}
          {existingSession() ? (
            <>
              <AutoReviewStrip />
              <PullRequestWatchStrip sessionId={id} />
              <ExtensionWaitStrip sessionId={id} />
              <BackgroundShellsStrip sessionId={id} directory={path} />
              <RevertedMessagesStrip sessionId={id} directory={path} />
              <QueuedMessagesStrip target={deps.queueState.parentMessageQueueTarget} composerAgentName={deps.selection.currentAgentName}
                onEditMessage={deps.queueActions.handleQueuedMessageEdit} onSendMessage={deps.queueActions.handleQueuedMessageSend} />
              <SessionDoneHintRow sessionId={id} directory={path} />
              {!isMobile() ? <SessionReviewHintRow sessionId={id} directory={path} onAIReview={() => deps.sessionScope.setReviewDialogOpen(true)} /> : null}
            </>
          ) : null}
          {!btw() ? <SessionSuggestionChip testID={part(deps.testID, "suggestion")} sessionId={id} directory={path} hidden={hiddenSuggestion()} onApply={apply} suggestion={deps.sessionSuggestion} /> : null}
          {status ? <ComposerStatusStrip testID={part(deps.testID, "agent")} text={status} /> : null}
        </>
      );
    },
    get mobileModelAgentRow() {
      return isMobile() ? (
        <View testID={part(deps.testID, "mobile")} class="flex-row items-center justify-between gap-x-2 px-3.5 pb-2 pt-0.5">
          {btw() ? (
            <ModelControls sessionId={deps.sessionScope.btwComposerSessionId} selection={deps.selection.effectiveBtwSelection} rememberVariantPicks={false} />
          ) : (
            <>
              <View class="min-w-0 flex-row items-center gap-0.5">
                <MobileModelButton testID={part(deps.testID, "model")} onOpenModel={() => deps.sessionLifecycle.handleOpenMobilePanel("model")} className="min-w-0 px-0" />
                <MobileEffortButton onCycleThinking={deps.editorActions.handleCycleThinking} onOpenThinking={deps.editorActions.handleOpenThinkingPanel} />
              </View>
              <MobileAgentButton onOpenAgentPanel={deps.referencePicker.handleOpenAgentPanel} onCycleAgent={deps.editorActions.handleCycleAgent} className="shrink-0 px-0" />
            </>
          )}
        </View>
      ) : null;
    },
  };
}
