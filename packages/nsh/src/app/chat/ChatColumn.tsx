import { cleanup, effect, keymap, platform, signal, untracked, View } from "nsh";
import type { Accessor, JSX } from "nsh";

import { isMiniChatWindow } from "@/lib/miniChatWindow";
import { suggestPlanTitleFromText } from "@/lib/messages/messageText";
import { isChatDirectoryPath } from "@/lib/chatDirectories";
import { getEffectiveShortcutCombo } from "@/lib/shortcuts/effectiveCombo";
import { useSnippetsStore } from "@/stores/useSnippetsStore";
import { useUIStore } from "@/stores/useUIStore";

import { UNREAD_REPLY_TOP_GAP } from "../../chat/open-position";
import type { ChatRequests } from "../composer/chat-requests";
import { composerRecording } from "../composer/composer-recording";
import { LeadStrip } from "../lead/lead-strip";
import { isPromptMoving } from "../composer/stop-take-back";
import { subscribeMessageFocus } from "../../chat/message-focus";
import { createChatComposer } from "./chat-composer";
import { Transcript } from "../../chat/Transcript";
import { focusedField } from "../../host/focus";
import { toNshChord } from "../../host/shortcut-bridge";
import { trace, tracing } from "../../testbuild/trace";
import type { TranscriptMessage } from "../../sources/transcript-source";
import { useChatKeyboardNavigation } from "../../ported/components/chat/column/chatKeyboardNavigation";
import { useStatusOverlayHeight } from "../../ported/components/chat/column/useStatusOverlayHeight";
import { snapshot } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { ChatErrorBoundary } from "../../ui/chat-error-boundary";
import ChatEmptyState from "../../ui/chat-empty-state";
import { ChatScrollFadeEnd } from "../../ui/chat-scroll-fade-end";
import { ChatScrollFadeTop } from "../../ui/chat-scroll-fade-top";
import { activeThemeBackdrop } from "../../state/theme-backdrop";
import { ChatSearchBar, type ChatSearchBarProps } from "../../ui/chat-search-bar";
import { ForkSessionDialog } from "../../ui/fork-session-dialog";
import { RevertedMessagesStrip } from "../../ui/reverted-messages-strip";
import { AskOtherModelsDialog } from "../../ui/ask-other-models-dialog";
import { ComposerSlot } from "../connection/connected-composer-slot";
import type { FloatingPanelClearance } from "../../ui/composer-floating-panel";
import { ReturnToParentButton } from "../../ui/return-to-parent-button";
import { SaveProjectPlanDialog } from "../../ui/save-project-plan-dialog";
import { SnippetQuickCreateDialog } from "../../ui/snippet-quick-create-dialog";
import { TimelineDialog } from "../../ui/timeline-dialog";
import { answerRunActions } from "../multirun/real-modules";
import { createMessageImage } from "./message-image";
import { createMessageSelection } from "./message-selection";
import { createSelectionImage } from "./selection-image";
import type { ChatData } from "./chat-data";
import { chatPlaceholder } from "./chat-placeholder";
import { createKeptChats } from "./kept-chats";
import { createPromptNavigation } from "./prompt-navigation";
import { createSessionLoadState, keepSavedHistory } from "./saved-history";
import { ColumnApprovals, columnInset } from "./column-approvals";
import { chatColumnWidth } from "../../ui/chat-column-width";
import { createColumnRequests } from "./column-requests";
import { loadSearchHits } from "./search-hits";
import { createWorkStatusCard } from "./work-status-card";
import { phoneSurface } from "../../host/phone-surface";
import { createChatColumn } from "./chat-column-state";
import { ReadOnlySessionRows } from "../composer/read-only-rows";
import { createAnswerActions } from "./answer-actions";

export type ChatComposerInput = {
  sessionId: Accessor<string>;
  directory: Accessor<string | null>;
  active: Accessor<boolean>;
  working: Accessor<boolean>;
  promptReadOnly: Accessor<boolean>;
  scrollToBottomOnSend: () => void;
  send: (message: TranscriptMessage) => Promise<void>;
  /** The open floating panel over the composer (the history search or the btw panel) and how far it reaches above it, or null when none shows. */
  onFloatingPanelClearance: (clearance: FloatingPanelClearance | null) => void;
  requests: ChatRequests;
  revertRow: () => JSX.Element;
};

export type ChatColumnProps = {
  sessionId: string | null;
  directory: string | null;
  active?: boolean;
  openSession: (sessionId: string, directory: string | null) => void;
  onAutoOpenDraft?: () => void;
  onFirstTranscriptFrame?: () => void;
  registerParentSessionBack?: (handler: (() => void) | null) => void;
  renderComposer?: (input: ChatComposerInput) => JSX.Element;
  testID?: string;
};

const noop = () => undefined;

type SearchScrollNode = NonNullable<ChatSearchBarProps["scrollNode"]>;

export function ChatColumn(props: ChatColumnProps & { data: ChatData }) {
  const chat = createChatColumn(props);
  const {
    entry, data, hasOlder, loadingOlder, part, transcript, contextsOf, promptSession, promptReadOnly, atEnd, scrolledOffTop, turn,
    working, opened, loaded, spaceStopped, hasSession, search, focused, pressedInside, active, searchEnabled, shortcutOverrides, empty,
    expandedInput, holdsOtherChat, timelineHasLayout, showsWork, parentSession, snippets, timelineOpen, initError, access,
  } = chat;

  // A local send or an explicit jump takes precedence over a pending unread measurement.
  const goTo = (place: "toEnd" | "sent") => () => {
    entry.takeViewport();
    chat.view?.[place]();
  };

  const history = data.loadOlder ? {
    hasOlder,
    loading: loadingOlder,
    testID: part("load-older"),
    loadOlder: () => {
      const sessionId = props.sessionId;
      if (!sessionId || !hasOlder() || loadingOlder()) return;
      entry.takeViewport();
      void entry.loadOlder(sessionId).catch((error) => console.warn("[history] Could not load older messages:", error));
    },
  } : undefined;

  // React's giveUp: a message whose match is not drawn is still brought into view.
  const showMessageOf = (request: Parameters<SearchScrollNode["showSearchMatch"]>[0]) => {
    const messageId = request.target.messageId;
    const row = transcript.rowOfMessage(messageId);
    const rowKey = row >= 0 ? transcript.rows()[row]?.key : undefined;
    if (rowKey === undefined) return;
    request.takeViewport();
    if (chat.view) chat.view.holdAnchor({ rowKey, messageId, offsetTop: UNREAD_REPLY_TOP_GAP });
    else transcript.scrollToRowAt(row, UNREAD_REPLY_TOP_GAP);
  };

  // The search bar's scroll node: React's showSearchMatch on the native rows. The match is found by
  // counting in Rust, its part's row is brought in, and the view holds the match in the middle.
  const searchScrollNode: SearchScrollNode = {
    showSearchMatch: (request) => {
      const messageId = request.target.messageId;
      const match = request.sessionId === props.sessionId ? transcript.search.place(messageId, request.terms, request.place) : null;
      const row = match ? transcript.rowOfTextPart(messageId, match.partId) : -1;
      const rowKey = row >= 0 ? transcript.rows()[row]?.key : undefined;
      if (!match || rowKey === undefined) {
        if (request.sessionId === props.sessionId) showMessageOf(request);
        request.onNotFound();
        return noop;
      }
      request.takeViewport();
      const release = chat.view?.holdMatch({ rowKey, messageId, offsetTop: UNREAD_REPLY_TOP_GAP }, match) ?? noop;
      if (!chat.view) transcript.scrollToRowAt(row, UNREAD_REPLY_TOP_GAP);
      const frame = requestAnimationFrame(() => {
        request.onShown({ key: `m:${messageId}`, part: match.partId, row, order: match.order });
      });
      return () => {
        cancelAnimationFrame(frame);
        release();
      };
    },
    paintSearchHighlights: transcript.search.paint,
  };

  const timelineWidth = signal(0);
  const focusedTranscript = signal<{ shown: () => boolean } | null>(null);
  const messageImage = createMessageImage();
  const selection = createMessageSelection({
    transcript,
    sessionId: () => props.sessionId,
    directory: () => props.directory,
    readRecords: data.readRecords,
    image: createSelectionImage(messageImage, () => {
      const width = timelineWidth();
      return width > 0 ? Math.round(Math.min(width, chatColumnWidth()) - 2 * columnInset(width)) : null;
    }),
  });

  const chats = createKeptChats({
    transcript, contextsOf, promptSession, promptReadOnly,
    sessionId: () => props.sessionId,
    directory: () => props.directory,
    pins: () => pins(),
    selecting: selection.active,
    view: () => chat.view, findingPlace: entry.findingPlace, failed: () => load().loadStatus === "error",
    showView: (next) => { chat.view = next; },
    showAtEnd: atEnd.set,
    showScrolled: scrolledOffTop.set,
    showActiveTurn: (turnId) => promptNavigation.onActiveTurn(turnId),
    leaveView: () => { entry.rememberPosition(); chat.view = null; },
    draw: ({ store, scope, shown, ...own }) => (
      <Transcript
        {...own}
        store={store}
        hidden={() => !shown()}
        historyRead={() => !shown() || !data.unreadHistory?.()}
        onUserScroll={() => { if (untracked(shown)) entry.takeViewport(); }}
        onFocusChange={(has) => {
          if (has) focusedTranscript.set({ shown });
          else if (untracked(focusedTranscript)?.shown === shown) focusedTranscript.set(null);
        }}
        phone={phoneSurface()}
        expandTables={!phoneSurface()}
        filePanelDirectory={() => scope.directory() ?? ""}
        sessionDirectory={() => scope.directory() ?? ""}
        openSession={props.openSession}
        gutterInsideColumn gutterPx={columnInset}
        initialScrollAtEnd={!untracked(entry.hasRememberedPosition)}
        floor={() => chat.composer}
        tailReserve={composerTail.tailInset() + (panelClearance()?.tailReserve ?? 0)}
        history={history}
        runRewind={runRewind()}
        renderActions={data.messageActions ? renderActions(scope) : undefined}
        selecting={scope.selecting}
        selectionOf={(unit) => (scope.selecting() ? selection.selectionOf(unit) : null)}
        selectionMenu
        footer={() => (shown() ? <><ColumnApprovals scope={scope} rows={store.rows()} testID={part("approvals")} />{turn.failure()}{column.footer()}</> : null)}
      />
    ),
  });
  const workStatus = createWorkStatusCard({
    sessionId: () => props.sessionId,
    directory: () => props.directory,
    working,
    repositoryEnabled: () => !isChatDirectoryPath(props.directory ?? undefined),
    historyLoaded: loaded,
    sources: data.workStatus,
    testID: props.testID,
  });

  transcript.follow();
  cleanup(() => {
    entry.close();
    transcript.dispose();
  });

  keepSavedHistory({ data, transcript, opened, loaded, sessionId: () => props.sessionId, directory: () => props.directory, findingPlace: entry.findingPlace, needsHistory: entry.needsHistory, onSavedCopy: entry.savedCopy });
  const load = createSessionLoadState({ data, loaded, spaceStopped, sessionId: () => props.sessionId });
  effect(() => {
    const current = opened();
    if (!current || current !== props.sessionId || current === chat.shown) return;
    chat.shown = current;
    untracked(() => {
      const place = chats.placeOf(current);
      entry.enter(current);
      if (platform.os !== "web") chat.view?.resetPosition();
      transcript.open();
      if (platform.os === "web") chat.view = place?.view ?? null;
      if (place) entry.keepPlace();
    });
  });
  entry.follow();
  effect(() => subscribeMessageFocus(() => untracked(entry.show)));
  effect(() => {
    if (!hasSession() && props.onAutoOpenDraft && !data.connectionError()) untracked(() => props.onAutoOpenDraft?.());
  });
  effect(() => {
    props.sessionId;
    search.set(null);
  });
  if (tracing("chat-focus")) {
    effect(() => trace("chat-focus", "column-focused", { focused: focused(), t: Date.now() }));
    effect(() => trace("chat-focus", "search-state", { search: search(), t: Date.now() }));
  }
  effect(() => {
    const sessionId = props.sessionId;
    const takesShortcut = focused() || (focusedField() === null && pressedInside());
    if (!sessionId || !active() || !searchEnabled() || !takesShortcut) {
      untracked(() => trace("chat-focus", "find-unbound", { session: props.sessionId, active: active(), enabled: searchEnabled(), focused: focused(), t: Date.now() }));
      return;
    }
    const combo = getEffectiveShortcutCombo("find_in_file", shortcutOverrides()).trim();
    if (!combo || /\s/.test(combo)) {
      trace("chat-focus", "find-no-combo", { combo, t: Date.now() });
      return;
    }
    const chord = toNshChord(combo);
    trace("chat-focus", "find-bound", { session: sessionId, chord, t: Date.now() });
    const dispose = keymap.bind(chord, () => {
      trace("chat-focus", "find-fired", { session: sessionId, t: Date.now() });
      search.set({ sessionId, request: ++chat.request });
    }, { when: "always", overFocused: focused() });
    return () => {
      dispose();
      trace("chat-focus", "find-unbind", { session: sessionId, t: Date.now() });
    };
  });

  const { shows: showsPlaceholder, Stage: PlaceholderStage } = chatPlaceholder({ transcriptOpen: () => transcript.session()?.id === props.sessionId, hasRows: () => !empty(), holdsSkeleton: chats.holdsSkeleton, findingPlace: entry.findingPlace, input: () => ({
    testID: part("placeholder"),
    draftOpen: false,
    draftPresentationExiting: false,
    useCompactDraftLayout: platform.idiom === "phone",
    isDesktopExpandedInput: expandedInput(),
    isSessionHydrating: !loaded(),
    messageCount: transcript.hasMessages() && !holdsOtherChat() ? 1 : 0,
    showsCachedRows: data.opened().cacheOnly === true,
    sessionIsWorking: working(),
    effectiveSessionDirectory: props.directory ?? undefined,
    ...load(),
  }) });
  let firstFrameReported = false;
  effect(() => {
    const notify = props.onFirstTranscriptFrame;
    if (!notify || firstFrameReported || !loaded() || (!empty() && (showsPlaceholder() || !timelineHasLayout() || entry.findingPlace()))) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        firstFrameReported = true;
        notify();
      });
    });
    return () => cancelAnimationFrame(frame);
  });
  const promptNavigation = createPromptNavigation({
    transcript,
    sessionId: () => props.sessionId,
    directory: () => props.directory,
    transcriptShown: () => !showsPlaceholder(),
    contextsOf,
    resumeToBottom: goTo("toEnd"),
    testID: part("navigator"),
  });
  useHook(() => useChatKeyboardNavigation({
    currentSessionId: active() ? props.sessionId : null,
    isDesktopExpandedInput: expandedInput(),
    navigation: promptNavigation,
    transcriptFocused: focusedTranscript()?.shown() ?? false,
  }));
  // React's floating panel clearance: the end fade, the list's tail and the riders make room for it.
  const column = createColumnRequests({
    atEnd,
    sessionId: () => props.sessionId,
    directory: () => props.directory,
    transcriptShown: () => !showsPlaceholder() && !expandedInput(),
    show: (block) => {
      entry.takeViewport();
      chat.view?.showBlock(block);
    },
    toEnd: goTo("toEnd"),
    testID: part("waiting"),
  });
  const { requests, clearance: panelClearance } = column;
  const drawsWork = () => working() && !requests.asking();
  effect(() => transcript.holdWork(requests.asking()));
  const composerTail = createChatComposer(() => props.sessionId, { expanded: () => expandedInput(), working: () => showsWork() && drawsWork(), readOnly: () => promptReadOnly() });
  const statusOverlay = useHook(() => useStatusOverlayHeight());

  const stopSession = async (sessionId: string) => {
    try {
      await data.abort(sessionId);
    } catch (error) {
      console.error("[chat] abort failed", error);
    }
  };

  const answers = createAnswerActions(chat, props, { messageImage, selection });
  const {
    pins, runRewind, renderActions, reverting, actionScope, answerFork, answerForkCatalog, answerForkIsGitRepo, answerForkPending,
    startFromAnswer, answerPlan, planActions, answerComparison, comparisonFirstPrompt, forkFromTimeline, revertTo,
  } = answers;

  const composerInput: ChatComposerInput = {
    sessionId: () => props.sessionId ?? "",
    directory: () => props.directory,
    active: () => active() && !selection.active(),
    working,
    promptReadOnly,
    scrollToBottomOnSend: goTo("sent"),
    send: (message) => {
      const sessionId = props.sessionId;
      return sessionId ? transcript.send(sessionId, message) : Promise.reject(new Error("No session is open"));
    },
    onFloatingPanelClearance: column.onComposerClearance,
    requests,
    revertRow: () => {
      const staged = transcript.revert();
      if (!staged || holdsOtherChat() || !props.sessionId || isPromptMoving(props.sessionId) || !data.messageActions?.restore) return null;
      return <RevertedMessagesStrip
        sessionId={props.sessionId}
        revertMessageID={staged.messageId}
        items={staged.prompts.length ? staged.prompts : [{ id: staged.messageId }]}
        restoring={reverting()}
        clearStagedRevert={async () => {
          const scope = actionScope();
          if (scope) await scope.actions.restore?.(scope.sessionId, scope.directory, scope.isCurrent);
        }}
        testID={part("reverted")}
      />;
    },
  };

  return (
    <ChatErrorBoundary sessionId={props.sessionId ?? undefined} testID={part("boundary")}>
      <View
        testID={props.testID}
        class={`relative h-full min-h-0 flex-1 flex-col ${activeThemeBackdrop() ? "" : "bg-background"}`}
        onLayout={({ bounds }) => workStatus.measure(bounds.size.width, bounds.size.height)}
        onFocusIn={() => {
          trace("chat-focus", "column-focus-in", { t: Date.now() });
          focused.set(true);
        }}
        onFocusOut={() => {
          trace("chat-focus", "column-focus-out", { t: Date.now() });
          focused.set(false);
          pressedInside.set(false);
        }}
        onTouchStartCapture={() => pressedInside.set(true)}
      >
        {hasSession() ? (
          <View testID={part("surface")} class="relative min-h-0 flex-1 flex-col">
            <ReturnToParentButton
              testID={part("parent")}
              sessionId={props.sessionId}
              directory={props.directory ?? undefined}
              hidden={false}
              parentSession={parentSession()}
              openSession={props.openSession}
              registerParentSessionBack={props.registerParentSessionBack}
            />
            <LeadStrip testID={part("lead-overview")} sessionId={props.sessionId} directory={props.directory} standalone={isMiniChatWindow()} />
            <PlaceholderStage hidden={expandedInput()}>
              <View
                testID={part("timeline")}
                class={showsPlaceholder() ? "hidden" : "relative min-h-0 flex-1"}
                onLayout={({ bounds }) => {
                  timelineHasLayout.set(bounds.size.height > 0);
                  timelineWidth.set(bounds.size.width);
                }}
              >
                <Each of={chats.owners()} key={(owner) => owner}>{chats.mount}</Each>
                {() => scrolledOffTop() ? <ChatScrollFadeTop testID={part("fade-top")} /> : null}
                <ChatScrollFadeEnd
                  testID={part("fade-end")}
                  composerInset={composerTail.height() + (panelClearance()?.clearance ?? 0)}
                  liveTail={showsWork() && drawsWork() && atEnd()}
                  statusRowClearance={drawsWork() ? statusOverlay().composerOverlayHeight : 0}
                />
                {promptNavigation.rail()}
              </View>
            </PlaceholderStage>
            {search()?.sessionId === props.sessionId && searchEnabled() && props.sessionId ? (
              <View testID={part("search")} class="absolute end-3 top-2 z-20" style={{ pointerEvents: "box-none" }}>
                <ChatSearchBar
                  sessionId={props.sessionId}
                  scrollNode={searchScrollNode}
                  searchResults={loadSearchHits}
                  focusRequest={search()?.request ?? 0}
                  onTakeViewport={entry.takeViewport}
                  onClose={() => search.set(null)}
                />
              </View>
            ) : null}
            <ComposerSlot
              testID={part("composer")}
              attachComposerSlot={(node) => { chat.composer = node; }}
              renderChatInput={props.renderComposer ? () => composerTail.render(() => props.renderComposer?.(composerInput)) : undefined}
              floatingComposer={!expandedInput()}
              floatingPanelClearance={panelClearance()?.clearance ?? 0}
              onLayout={composerTail.onLayout} glideStyle={composerTail.glideStyle()}
              onStatusOverlayNode={(node) => statusOverlay().onStatusOverlayNode(node)}
              onStatusOverlayLayout={(event) => statusOverlay().onStatusOverlayLayout(event)}
              isDesktopExpandedInput={expandedInput()}
              draftLayoutVisible={false}
              useCompactDraftLayout={platform.idiom === "phone"}
              draftPresentationExiting={false}
              showRiders={!expandedInput() && !showsPlaceholder() && !empty()}
              showScrollToBottom={!atEnd()}
              sessionIsWorking={drawsWork()}
              status={turn.status()}
              onResumeToLatest={goTo("toEnd")}
              userOwnsScroll={!atEnd()}
              promptReadOnly={promptReadOnly()}
              messageSelectionActive={selection.active()}
              selectionBar={selection.bar} recording={composerRecording()}
              currentSessionId={props.sessionId}
              directory={props.directory ?? undefined}
              isMobile={platform.idiom === "phone"}
              permissionCount={requests.permissions().length}
              permissionDock={requests.permissionDock}
              formDock={requests.formDock}
              spaceArchiveName={access.spaceArchiveName()}
              outsideFolder={access.outsideFolder()}
              folderMove={access.folderMove}
              readOnlyRows={props.sessionId && promptReadOnly() ? (
                <ReadOnlySessionRows sessionId={props.sessionId} directory={props.directory} folderInBanner={access.outsideFolder() !== undefined} busy={working()} />
              ) : null}
              sessionStatusType={working() ? "busy" : "idle"}
              active={active()}
              operatorChild={access.operatorChild()}
              onAbortOperation={stopSession}
              scrollToBottomOnSend={goTo("sent")}
            />
            <SnippetQuickCreateDialog
              snippets={snippets()}
              loadSnippets={snapshot(useSnippetsStore).loadSnippets}
              createSnippet={snapshot(useSnippetsStore).createSnippet}
            />
            {() => {
              const dialog = answerFork();
              return dialog ? (
                <ForkSessionDialog
                  open
                  testID={part("answer-fork")}
                  onOpenChange={(open) => { if (!open) answerFork.set(null); }}
                  projectDirectory={dialog.scope.directory}
                  catalogDirectory={answerForkCatalog() ?? dialog.scope.directory}
                  sourceSessionId={dialog.scope.sessionId}
                  worktreeProjectDirectory={dialog.projectDirectory}
                  canCreateWorktree={Boolean(dialog.projectDirectory && answerForkIsGitRepo())}
                  submitting={answerForkPending()}
                  onConfirm={startFromAnswer}
                />
              ) : null;
            }}
            {answerPlan() ? (
              <SaveProjectPlanDialog
                open
                testID={part("answer-plan")}
                onOpenChange={(open) => { if (!open) answerPlan.set(null); }}
                initialTitle={suggestPlanTitleFromText(answerPlan()?.text ?? "")}
                sourceText={answerPlan()?.text ?? ""}
                saving={planActions().isSavingPlan}
                onSave={(title) => {
                  if (answerPlan()?.scope.isCurrent() && !planActions().isSavingPlan) return planActions().handleConfirmSaveAsPlan(title);
                }}
              />
            ) : null}
            {() => {
              const comparison = answerComparison();
              return comparison ? (
                <AskOtherModelsDialog
                  open
                  testID={part("answer-comparison")}
                  session={comparison.session}
                  turnUserMessageId={comparison.turnId}
                  firstPrompt={comparisonFirstPrompt()}
                  askOtherModels={answerRunActions.askOtherModels}
                  isCurrent={comparison.scope.isCurrent}
                  onOpenChange={(open) => { if (!open && answerComparison() === comparison) answerComparison.set(null); }}
                />
              ) : null;
            }}
            {workStatus.overlay()}
            {() => messageImage.view()}
            <TimelineDialog
              testID={part("timeline-dialog")}
              open={timelineOpen()}
              onOpenChange={(open) => snapshot(useUIStore).setTimelineDialogOpen(open)}
              onScrollToMessage={(messageId) => Promise.resolve(transcript.revealMessage(messageId))}
              onResumeToLatest={goTo("toEnd")}
              onScrollByTurnOffset={promptNavigation.scrollByTurnOffset}
              canLoadEarlier={history?.hasOlder()}
              isLoadingEarlier={history?.loading()}
              onLoadEarlier={history?.loadOlder}
              forkFromMessage={forkFromTimeline}
              revertToMessage={(_session, messageId, { files }) => revertTo(messageId, files)}
              prompts={promptNavigation.timelinePrompts}
              sessionSelection={{ sessionId: props.sessionId, directory: props.directory }}
              syncDirectory={props.directory ?? undefined}
              deviceInfo={{ isMobile: platform.idiom === "phone" || platform.idiom === "pad", isTablet: platform.idiom === "pad" }}
            />
          </View>
        ) : props.onAutoOpenDraft && !data.connectionError() ? null : (
          <ChatEmptyState testID={part("empty")} initError={initError()} />
        )}
      </View>
    </ChatErrorBoundary>
  );
}
