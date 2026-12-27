import { cleanup, keyboardFrame, signal, untracked, Text, View, type Accessor } from "nsh";
import type { JSX, ViewRef } from "nsh";

import { legacyChatQuoteAnchor } from "@/lib/chatQuoteAnchor";
import { opencodeClient } from "@/lib/opencode/client";
import { useUIStore } from "@/stores/useUIStore";
import { composerReferenceKey } from "@/components/chat/composer/composerReferences";

import { useInlineCommentDraftStore } from "@/stores/useInlineCommentDraftStore";
import { parseSlashCommand } from "@/components/chat/composer/submit/slashCommands";
import { continuesSessionMention } from "@/components/chat/composer/input/composerMentionTokens";
import { useBtwStore } from "@/stores/useBtwStore";
import { useSessionGoalArmStore } from "@/stores/useSessionGoalArmStore";

import { LiveBtwBody } from "../btw/LiveBtwBody";
import type { FloatingPanelClearance } from "../../ui/composer-floating-panel";
import { t } from "../../lib/i18n";
import { chatActionUnavailable } from "../connection/action-availability";
import { select } from "../../state/bind";
import { getRuntimeKey } from "../../state/runtime-switch";
import { Composer } from "../../ui/composer/Composer";
import { IconButton } from "../../ui/icon-button";
import { QuoteHighlights } from "../../chat/quote-highlights";
import { ComposerContextRows } from "../../ui/composer-context-rows";
import { ComposerDraftRows, ComposerSessionRows } from "./composer-top-rows";
import { localStorageState, pendingStorageWrites, recoverStorage, subscribeStorageState } from "../../state/storage";
import { toast } from "../../ui/toast";
import { registerFileMentionZone } from "../../ui/file-mention-drag";
import { renderComposerForm } from "../../ui/render-composer-form";
import { publishSessionDrafts } from "./session-draft-publishing";
import { ComposerEditorNode, trackDraftEditor } from "../draft/draft-exit";
import { clearSessionGoal, setSessionGoal } from "../goals/goal-actions";
import { observeGoalObjective } from "../goals/goal-objective";
import { observeGoalCheckAvailable, observeSessionGoal } from "../goals/goal-state";
import { sessionCommandOf } from "./session-commands";
import { createAttachSheet } from "./attach-sheet";
import { imageSaveMode } from "./attachment-preview";
import { removeReceivedPageReference } from "./received-page-context";
import type { ChatRequests } from "./chat-requests";
import { QueuedMessagesHost } from "./queued-messages-host";
import { storePicks } from "./composer-choices";
import { drafts } from "./composer-host-model";
import { lacksModel } from "./send-failure";
import { createComposerDraft } from "./composer-host-draft";
import { createComposerTargets } from "./composer-host-targets";
import { DraftTargetDialogs } from "./draft-target-row";
import { createComposerReferences } from "./composer-references";
import { createComposerSending } from "./composer-host-sending";

export type ComposerHostProps = {
  /** The open session, `null` while the new-session draft is shown. */
  sessionId: string | null;
  /** The session's directory, or the folder the new session starts in (empty: none chosen yet). */
  directory: string;
  /** The new-session draft is shown: Send starts a session in `directory`. */
  draft: boolean;
  /**
   * The shown session's transcript reports a turn in flight. The native session list can keep the
   * row idle for a running turn, so this is what turns the action button into Stop.
   */
  sessionWorking?: Accessor<boolean>;
  promptReadOnly?: Accessor<boolean>;
  /**
   * Called once the server took the message; `started` for a session the draft created, with the
   * directory it started in (a Chats draft's own new folder, a pending worktree's path).
   */
  scrollToBottomOnSend?: () => void;
  onSent?: (result: { sessionId: string; started: boolean; directory: string }) => void;
  /** The draft's project or branch target changed to `directory` (desktop draft). */
  onDirectoryChange?: (directory: string | null) => void;
  placeholder?: string;
  /**
   * The open session's /btw side conversation: the command, the panel over the composer and its
   * composer. One composer at a time holds it (the data layer follows one side session): the main
   * chat column's.
   */
  btw?: boolean;
  pinned?: boolean;
  /** How far the open floating panel (the history search or the btw panel) reaches above the composer, for the column's fade, tail and riders. */
  onFloatingPanelClearance?: (clearance: FloatingPanelClearance | null) => void;
  requests?: ChatRequests;
  revertRow?: () => JSX.Element;
  testID?: string;
};
const NO_COMMANDS: readonly never[] = [];
/** The commands the live composer completes: React's /btw, which it lists while a session is open (CommandAutocomplete). */
const BTW_COMMANDS = () => [{ name: "btw", description: t("chat.commandAutocomplete.command.btwDescription") }];
publishSessionDrafts(drafts);

let storageWarning: string | undefined;
function reflectStorage() {
  if (!localStorageState().durable) {
    storageWarning ??= toast.warning("Local storage is unavailable. Changes may be lost when you close the app.", {
      duration: Infinity,
      action: { label: t("startup.initRecovery.retry"), onClick: () => { void recoverStorage().then(reflectStorage); } },
      onDismiss: () => { storageWarning = undefined; },
    });
  } else if (storageWarning && !pendingStorageWrites()) {
    toast.dismiss(storageWarning);
    storageWarning = undefined;
  }
}

export function ComposerHost(props: ComposerHostProps) {
  cleanup(subscribeStorageState(() => untracked(reflectStorage)));
  untracked(reflectStorage);
  const quoteHighlights = QuoteHighlights();
  const draftState = createComposerDraft(props, { openBtw: (...args) => openBtw(...args), followDictation: (...args) => dictation.followMoved(...args) });
  const {
    PINNED, pinnedSelection, inlineTarget, referenceTarget, choices, btwActive, requests, busy, key, composerMode, promptHistory, sessionFolder, blocked, checks,
    btwComposerId, btwPanel, show, target, targetDirectory, exiting, prepareTypedChat, api, btwOn, IS_MOBILE, newDraft, draftDirectory, focusEditor,
    btwBusy, btwTurnHeld, agentPromptName, expandedComposer, agentEntries, sessionEntries, completions, draftLanguage, guestSendHeld, guestRouteFor,
    starting, missingAttachments, editKey, sessionCommands, btwPanels, submitGuest, start, publishClearance, btwVisible, draftCentered,
  } = draftState;

  const targetState = createComposerTargets(draftState, props, { hasContext: () => hasContext() });
  const {
    openBtw, btwSelection, working, queue, exitBtw, sendRest, sendBtw, followUp, promoteFork, destroyFork, draftTargetRow,
    restWaits, reviewing, pageWaiting, sendQueued, permission, heading,
  } = targetState;

  const sendingState = createComposerSending(draftState, targetState, props);
  const {
    usedHere, dictation, hasContext, phoneHeight, parallelRun, inlineDrafts, attachmentPreview, largePasteOffer, editorFocused, mobileShell,
    composing, controls, modelControlsProps, mobilePanel, classes, canStop, stop, linkedPages, agentStatusText, applySuggestion,
    mobileModelAgentRow, startStarter,
  } = sendingState;

  const references = createComposerReferences({
    directory: targetDirectory, target: referenceTarget, key, aside: btwActive, pinned: PINNED, api,
    sessionId: () => props.draft ? null : props.sessionId,
    workDraftId: () => props.draft ? newDraft().workDraftId ?? null : null,
    shell: () => composerMode() === "shell",
  });

  const inputShown = signal(true);
  const editor = (
    <Composer
      bare
      inputShown={inputShown()}
      mobile={IS_MOBILE}
      heightLimit={phoneHeight?.limit}
      expanded={IS_MOBILE ? undefined : expandedComposer()}
      onExpandedChange={IS_MOBILE || PINNED ? undefined : (next) => useUIStore.getState().setExpandedInput(next)}
      placeholder={!btwActive() && composerMode() === "shell" ? t("chat.chatInput.placeholder.shell") : btwActive() ? t("chat.btw.mainComposerPlaceholder") : props.placeholder ?? t(IS_MOBILE ? "chat.chatInput.placeholder.chatCompact" : "chat.chatInput.placeholder.chat")}
      agents={agentEntries()}
      sessions={sessionEntries()}
      mentionsEnabled={!btwActive()}
      mentionContinuesPastSpace={(query) => continuesSessionMention(query, props.sessionId)}
      commands={btwOn() ? BTW_COMMANDS() : NO_COMMANDS}
      autocomplete={completions.composerProps}
      language={{ ...draftLanguage, readPastedLinks: references.readPastedLinks }}
      onOpenLink={references.openLink}
      onEscape={btwActive() && props.sessionId ? exitBtw : undefined}
      onPickCommand={(name) => {
        const id = props.sessionId;
        if (name !== "btw" || !id || !btwOn()) return false;
        return openBtw(id, "", drafts.draft(key()).attachments, true);
      }}
      sendDisabled={blocked()}
      // React runs `/btw` before it asks whether the session can take a message, so a busy session
      // still opens its side question.
      sendsWhileDisabled={(text) => (btwOn() && parseSlashCommand(text)?.name === "btw")
        || (!props.draft && Boolean(props.sessionId) && sessionCommandOf(text, btwActive() ? "normal" : composerMode(), IS_MOBILE) !== null)
        || (!guestSendHeld() && Boolean(guestRouteFor(text)))}
      interceptSend={() => (!starting() && parallelRun.submit()) || sendRest()}
      hasExternalContent={hasContext()}
      hasComments={inlineDrafts().length > 0}
      missingAttachments={missingAttachments()}
      onOpenAttachment={(attachment) => attachmentPreview.openByName(attachment.filename)}
      imageSaveMode={imageSaveMode}
      onLargePasteOfferChange={(offer) => largePasteOffer.set(offer)}
      inputMode={btwActive() ? "normal" : composerMode()}
      onInputModeChange={(mode) => {
        if (btwActive()) return false;
        composerMode.set(mode);
        return true;
      }}
      onFocusChange={(focused) => { editorFocused.set(focused); usedHere(focused); promptHistory.setFocused(focused); mobileShell?.onFocusChange(focused); }}
      history={promptHistory.source}
      onCompositionChange={(text) => composing.set(text !== null)}
      onReady={(ready) => {
        draftState.composer = ready;
        api.set(ready);
        ready.resetDraft();
        show(key(), !btwActive() && !PINNED);
      }}
      onDraftChange={(text, entries) => {
        const id = editKey();
        draftState.drafts.edit(id, text, drafts.draft(id).attachments, entries);
        prepareTypedChat(text);
      }}
      onAttachmentsChange={(attachments) => {
        const id = editKey();
        draftState.drafts.edit(id, draftState.composer?.text() ?? drafts.draft(id).text, attachments);
      }}
      onSend={(message, how) => {
        const id = props.sessionId;
        const command = !props.draft && id ? parseSlashCommand(message.text) : null;
        const sessionCommand = id ? sessionCommandOf(message.text, btwActive() ? "normal" : composerMode(), IS_MOBILE) : null;
        const resend = () => draftState.composer?.send(how.direct);
        if (sessionCommand && id) return checks.refuses(resend) ? false : sessionCommands.submit(id, message, sessionCommand);
        if (id && btwOn() && command?.name === "btw") {
          if (btwActive() && (btwPanel().creating || btwPanels()[id]?.pendingSend)) return false;
          return openBtw(id, command.argument, message.attachments, false);
        }
        const guestRoute = guestRouteFor(message.text);
        if (guestRoute) return submitGuest(message, guestRoute);
        if (blocked()) return false;
        const inChat = !props.draft && !btwActive();
        const queues = inChat && followUp.queues(message.text, how.direct);
        if (!queues && checks.refusesLogin()) return false;
        if (inChat && sessionFolder.holdsSend()) return false;
        if (!queues && checks.refusesSpace(resend)) return false;
        if (props.draft) return !lacksModel(storePicks().model) && start(message);
        if (id && btwActive()) return sendBtw(id, message);
        if (!id || !followUp.prompt(id, message, how.direct)) return false;
        if (!queues) props.scrollToBottomOnSend?.();
        return true;
      }}
    />
  );

  // Read through getters, so the panel's stage follows only the panel's state: a session list
  // write (each relist) must not make the live fork transcript again.
  const btwPanelProps = {
    testID: "btw-panel",
    get panel() {
      return btwPanel();
    },
    get collapsedBusy() {
      return btwBusy();
    },
    onSetCollapsed: (parentId: string, collapsed: boolean) => useBtwStore.getState().setPanelState(parentId, { collapsed }),
    onPromote: promoteFork,
    onDestroy: destroyFork,
    onClearanceChange: (clearance: FloatingPanelClearance | null) => publishClearance("btw", clearance),
    // Made untracked: the panel's stage calls it, and the body's own reads (the side store it
    // opens) must not make the stage, and with it the fork's transcript, again.
    renderLiveBody: (ref: { btwSessionId: string; directory: string }) => untracked(() => (
      <LiveBtwBody
        testID="btw-panel-live"
        sessionId={ref.btwSessionId}
        directory={ref.directory}
        boundaryMessageID={btwPanel().boundaryMessageID}
        working={btwBusy()}
        onTurnHeld={(held) => btwTurnHeld.set(held)}
      />
    )),
  };

  const picking = signal(false);
  const holdWhilePicking = (picked: Promise<void> | undefined) => {
    if (!picked) return;
    picking.set(true);
    void picked.finally(() => picking.set(false));
  };
  const pickFiles = () => holdWhilePicking(controls()?.pickFiles());
  const attachSheet = IS_MOBILE ? createAttachSheet({
    references, pickFiles,
    pickPhoto: () => holdWhilePicking(controls()?.pickPhoto()),
    dropFocusReturn: () => mobileShell?.cancelOverlayCloseRestore(),
  }) : undefined;
  const openAttachSheet = attachSheet?.show ?? pickFiles;
  const send = () => {
    controls()?.send();
    if (!IS_MOBILE) requestAnimationFrame(focusEditor);
  };

  const goalEnabled = select(useUIStore, (state) => state.sessionGoalEnabled);
  const goalSession = () => props.draft ? null : props.sessionId;
  const goal = observeSessionGoal(goalSession, () => props.directory || null, goalEnabled, busy);
  const objectiveContent = observeGoalObjective(goalSession, () => goalEnabled() ? goal() : null);
  const goalCheckAvailable = observeGoalCheckAvailable(() => targetDirectory() || null, goalEnabled);
  const goalArmed = select(useSessionGoalArmStore, (state) => state.armed);
  const goalProps = {
    get goal() {
      return goal();
    },
    get objectiveContent() {
      return objectiveContent();
    },
    setSessionGoal,
    clearSessionGoal,
    get goalCheckAvailable() {
      return goalCheckAvailable();
    },
    get armed() {
      return goalArmed();
    },
    onArmedChange: (armed: boolean) => useSessionGoalArmStore.getState().setArmed(armed),
  };

  cleanup(requests.prepareReplies(async (id, directory) => {
    const picks = choices.picks(id);
    const slash = picks.model?.indexOf("/") ?? -1;
    const model = picks.model && slash > 0 ? { providerID: picks.model.slice(0, slash), id: picks.model.slice(slash + 1), variant: picks.variant ?? undefined } : undefined;
    if (model || picks.agent) await opencodeClient.applySendSelection(id, { model, agent: picks.agent ?? undefined }, directory, getRuntimeKey());
    return () => choices.sent(id, picks.revision);
  }));
  const chatEditorNode = ComposerEditorNode();
  const editorNode = (node: ViewRef | null) => (props.draft ? trackDraftEditor : chatEditorNode)(node);
  if (props.draft) cleanup(() => trackDraftEditor(null));
  const mentionOver = signal(false);
  let surface: ViewRef | null = null;
  registerFileMentionZone({
    view: () => surface,
    active: () => controls()?.visible() ?? false,
    setOver: mentionOver.set,
    drop: (path) => controls()?.insertMention(path),
  });
  const form = renderComposerForm({
    testID: "composer-form",
    get sessionId() {
      return props.sessionId;
    },
    get directory() {
      return targetDirectory() || null;
    },
    get newSessionDraftOpen() {
      return props.draft;
    },
    get inputMode() {
      return btwActive() ? "normal" : composerMode();
    },
    isMobile: IS_MOBILE,
    get expansion(): "desktop" | null {
      return expandedComposer() ? "desktop" : null;
    },
    get keyboardOpen() {
      return IS_MOBILE && keyboardFrame().height > 0;
    },
    isVSCode: false,
    mobileShell,
    get recordingActive() { return dictation.active(); },
    get mobileDictationVisible() { return dictation.overlayVisible(); },
    get dictationContentHeight() { return dictation.contentHeight(); },
    dictationHeightLimit: dictation.heightLimit, mobileDictation: IS_MOBILE ? dictation.overlay : undefined, desktopDictation: IS_MOBILE ? undefined : dictation.overlay,
    mobileModelControls: IS_MOBILE ? modelControlsProps : undefined,
    get mobileHolders() {
      return { controlsPanelOpen: mobilePanel() !== null, attachMenuOpen: attachSheet?.open() === true, systemPickerOpen: picking(), draftPickerOpen: draftTargetRow.picker() !== null, referencePickerOpen: references.pickerOpen() };
    },
    onExpandMobile: () => mobileShell?.expand(),
    radius: Number.parseFloat(classes.radius),
    get hasContent() {
      return controls()?.hasContent() ?? false;
    },
    get canSend() {
      return (controls()?.canSend() ?? false) || (restWaits() && !blocked());
    },
    get canAbort() {
      return canStop();
    },
    get autoReviewRunning() { return reviewing(); },
    get sessionBusy() {
      return working();
    },
    get isPageWaiting() {
      return pageWaiting();
    },
    get isDragging() {
      return mentionOver() || (controls()?.dragging() ?? false);
    },
    get isInternalDrag() {
      return mentionOver();
    },
    dropZoneRef: (view) => {
      surface = view;
      if (!view) controls()?.endDrops();
    },
    onFileDragEnter: () => controls()?.setDragging(true),
    onFileDragLeave: () => controls()?.setDragging(false),
    onReading: ({ id }) => controls()?.startDrop(id),
    onFiles: ({ files }) => controls()?.dropFiles(files),
    onPrimaryAction: send,
    onAbort: () => {
      const forkId = btwActive() ? btwPanel().btwSessionId : null;
      if (forkId && canStop()) stop(forkId);
      else if (props.sessionId && canStop()) stop(props.sessionId);
    },
    get isBtwActive() {
      return btwActive();
    },
    get isBtwPanelVisible() {
      return btwVisible();
    },
    get hasPendingPermission() {
      return requests.permissions().length > 0;
    },
    get offline() { return chatActionUnavailable(); },
    formDock: requests.formDock,
    permissionDock: requests.permissionDock,
    onExitBtw: exitBtw,
    get btwPanel() {
      return btwOn() ? btwPanelProps : undefined;
    },
    onPickLocalFiles: pickFiles,
    columnPinned: PINNED,
    onRunInParallel: parallelRun.open,
    get parallel() {
      return parallelRun.strip();
    },
    editorSlot: editor,
    onEditorShown: inputShown.set,
    get attachmentFilenames() { return controls()?.attachmentFilenames() ?? []; },
    dictationHeightHostRef: editorNode,
    get contextRows() {
      return hasContext() ? (
        <>
        <Each of={linkedPages()} key={composerReferenceKey}>
          {(page) => (
            <View class="flex-row items-center gap-2 px-3 py-1">
              <Text class="min-w-0 flex-1 truncate text-sm text-foreground">{page().title || t("chat.sharedPage.untitled")}</Text>
              <IconButton icon="close" label={t("chat.chatInput.contextPreview.remove")} onPress={() => removeReceivedPageReference(referenceTarget(), composerReferenceKey(page()))} />
            </View>
          )}
        </Each>
        <ComposerContextRows
          testID="composer-context-rows"
          draftTarget={inlineTarget()}
          drafts={inlineDrafts()}
          isMobile={IS_MOBILE}
          surfaceActive
          onOpenAttachment={attachmentPreview.openByName}
          quoteHighlights={quoteHighlights}
          legacyQuoteAnchor={legacyChatQuoteAnchor}
          updateDraft={(owner, draftId, updates) => useInlineCommentDraftStore.getState().updateDraft(owner, draftId, updates)}
          removeDraft={(owner, draftId) => useInlineCommentDraftStore.getState().removeDraft(owner, draftId)}
        />
        </>
      ) : undefined;
    },
    get historySearchOpen() { return promptHistory.open(); },
    historySearch: promptHistory.panel,
    get largeTextPasteOffer() { return largePasteOffer() ?? undefined; },
    get composerTopRows() {
      if (btwActive()) return undefined;
      if (props.draft) return <ComposerDraftRows targetDirectory={targetDirectory()} setupDirectory={draftDirectory()} workDraftId={newDraft().workDraftId} starting={starting() && !exiting()} unavailableMachine={draftTargetRow.unavailableMachine()} />;
      return (
        <ComposerSessionRows
          sessionId={props.sessionId} directory={props.directory || undefined} targetDirectory={targetDirectory()}
          busy={busy()} working={props.sessionWorking?.() === true} mobile={IS_MOBILE}
          folderMissing={sessionFolder.missing(props.sessionId)} folderRow={sessionFolder.row(props.sessionId, busy)}
          goal={goalEnabled() ? goal() : null} objectiveContent={objectiveContent()}
          revertRow={props.revertRow?.()} agentStatus={agentStatusText()}
          queueRow={queue.messages().length > 0 ? <QueuedMessagesHost queue={queue} agentName={agentPromptName()} offline={chatActionUnavailable()} onSend={sendQueued} focus={focusEditor} /> : null}
          suggestionHidden={(controls()?.hasContent() ?? false) || btwVisible() || queue.messages().length > 0 || requests.forms().length > 0}
          onApplySuggestion={applySuggestion} onReview={sessionCommands.openReview}
        />
      );
    },
    get footer() {
      return {
        ...classes,
        messageLength: controls()?.length() ?? 0,
        ...permission.footer(),
        // Escape twice in the composer stops a run (abort_run above); the Stop tooltip names it.
        escapeStops: !IS_MOBILE,
        ...dictation.footer(),
        repositoryProvider: references.repositoryProvider() ?? undefined,
        onOpenGitHubPicker: references.openRepositoryPicker,
        trackerPickers: references.trackerPickers(),
        attachGuests: references.attachGuests(),
        onOpenGuestAttach: references.openGuestAttach,
        onOpenAttachSheet: openAttachSheet,
        btwSelection: btwSelection(),
        pinnedSelection: pinnedSelection?.(),
        modelSessionId: btwComposerId(),
        waitingForOpenCode: false,
        modelControlsProps,
        parallelRun: parallelRun.footer(),
        goalProps,
        followUpBehavior: queue.followUp(),
      };
    },
    get mobileModelAgentRow() {
      return IS_MOBILE ? mobileModelAgentRow() : undefined;
    },
    get pill() {
      return {
        get message() { return api()?.controls.length() ? api()?.text() ?? "" : ""; },
        footerIconButtonClass: classes.footerIconButtonClass,
        iconSizeClass: classes.iconSizeClass,
        sendIconSizeClass: classes.sendIconSizeClass,
        stopIconSizeClass: classes.stopIconSizeClass,
        get repositoryProvider() { return references.repositoryProvider() ?? undefined; },
        get trackerPickers() { return references.trackerPickers(); },
        onOpenGitHubPicker: references.openRepositoryPicker,
        onOpenAttachSheet: openAttachSheet,
        followUpBehavior: queue.followUp(),
        ...dictation.pill(),
      };
    },
    get draftTargets() {
      return props.draft ? draftTargetRow.targets() : undefined;
    },
    get draftPresentation() {
      return draftCentered()
        ? { heading: heading(), projectLabel: target().projectLabel }
        : undefined;
    },
    get autocomplete() {
      return completions.popups();
    },
    get presetChips() {
      return draftCentered()
        ? { onSubmit: startStarter, deviceIsMobile: false }
        : undefined;
    },
  });

  return (
    <View testID={props.testID ?? "composer-host"} onLayout={phoneHeight?.onLayout} class={draftCentered() ? "w-full flex-1 justify-center" : expandedComposer() ? "flex w-full min-h-0 flex-1 flex-col" : "w-full"}>
      {form}
      {attachmentPreview.view}
      {attachSheet?.view()}
      {references.view}
      {sessionCommands.view}
      {() => props.draft ? <DraftTargetDialogs row={draftTargetRow} sheets={IS_MOBILE} /> : null}
    </View>
  );
}
