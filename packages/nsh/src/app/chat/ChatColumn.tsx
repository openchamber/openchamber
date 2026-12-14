import { cleanup, Clipboard, effect, host, keymap, platform, signal, untracked, View, windowSize } from "nsh";
import type { Accessor, JSX, ViewRef } from "nsh";

import { resolveChatPromptReadOnly } from "@/components/chat/chatPromptReadOnly";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { isSearchableQuery, MIN_QUERY_TERM_LENGTH, searchMessages, type MessageSearchHit } from "@/lib/messageSearch";
import { EMPTY_DIGEST_DRAFT, isDecided, keepDigestItems, sendsOnLastChoice } from "@/components/chat/column/leadDigestDraft";
import { MULTIRUN_EXECUTION_FORK_PROMPT_META_TEXT } from "@/lib/messages/executionMeta";
import { suggestPlanTitleFromText } from "@/lib/messages/messageText";
import { getMultiRunIdentity } from "@/lib/multirun/identity";
import type { Session } from "@/lib/opencode/model";
import type { ProjectRef } from "@/lib/projectContextApi";
import { isChatDirectoryPath } from "@/lib/chatDirectories";
import { traitsOf } from "@/lib/locations/traits";
import { useRemoteCatalogDirectory } from "@/lib/locations/useRemoteCatalogDirectory";
import { getContextObligatoryMessages } from "@/lib/contextObligatoryMessages";
import { getEffectiveShortcutCombo } from "@/lib/shortcuts/effectiveCombo";
import { isOperatorChildSession } from "@/lib/sessionOperatorChild";
import { isReviewSession } from "@/lib/sessionReviewMetadata";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useGitStore, useIsGitRepo } from "@/stores/useGitStore";
import { useSnippetsStore } from "@/stores/useSnippetsStore";
import { useUIStore } from "@/stores/useUIStore";
import { dismissLeadSuggestions, sendLeadReply } from "@/sync/session-lead";
import { beginSessionVisit, endSessionVisitSoon, readVisitBaseline } from "@/sync/session-unread";

import {
  opensAtUnreadStart,
  readSessionScrollPosition,
  rememberOutgoingSessionScrollPosition,
  sessionScrollKey,
  UNREAD_REPLY_TOP_GAP,
  visitBaseline,
} from "../../chat/open-position";
import { createMessageContexts } from "../../chat/message-contexts";
import { isLinkIdentifier, markMessageFocusShown, peekMessageFocus, settleMessageFocus, subscribeMessageFocus } from "../../chat/message-focus";
import { useProjectContextStore } from "../../chat/project-context";
import { TAIL_RESERVE, Transcript, type TranscriptView } from "../../chat/Transcript";
import type { Row } from "../../chat/rows";
import { focusedField } from "../../host/focus";
import { toNshChord } from "../../host/shortcut-bridge";
import { t } from "../../lib/i18n";
import { formatMessageTimestamp } from "../../lib/timeFormat";
import { trace, tracing } from "../../testbuild/trace";
import { nativeSidebarLists } from "../../ported/components/session/sidebar/nativeSidebarLists";
import type { TranscriptMessage } from "../../sources/transcript-source";
import { useStatusOverlayHeight } from "../../ported/components/chat/column/useStatusOverlayHeight";
import { useAssistantPlanActions } from "../../ported/components/chat/message/body/useAssistantPlanActions";
import { memo, select, snapshot } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { captureRuntimeInstance, getRuntimeApiBaseUrl } from "../../state/runtime-switch";
import { setStreamingSession } from "../../state/sync-bridge";
import { applySessionActivityTimingMutations } from "@/sync/session-activity-timing";
import { createTranscriptStore } from "../../stores/transcript";
import { ChatErrorBoundary } from "../../ui/chat-error-boundary";
import ChatEmptyState from "../../ui/chat-empty-state";
import { ChatScrollFadeEnd } from "../../ui/chat-scroll-fade-end";
import { ChatScrollFadeTop } from "../../ui/chat-scroll-fade-top";
import { activeThemeBackdrop } from "../../state/theme-backdrop";
import { ChatSearchBar, type ChatSearchBarProps } from "../../ui/chat-search-bar";
import { ForkSessionDialog } from "../../ui/fork-session-dialog";
import type { ForkSessionExecution } from "../../ui/fork-session-dialog";
import { Button } from "../../ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../../ui/dialog/dialog";
import { RevertedMessagesStrip } from "../../ui/reverted-messages-strip";
import { TranscriptRowActions } from "../../ui/assistant-turn-action-buttons";
import { AskOtherModelsDialog } from "../../ui/ask-other-models-dialog";
import { ComposerSlot } from "../../ui/composer-slot";
import { copyMessageLink } from "../../ui/copy-message-link-button";
import type { FloatingPanelClearance } from "../../ui/composer-floating-panel";
import { LeadDigestRow } from "../../ui/lead-digest-row";
import { ReturnToParentButton } from "../../ui/return-to-parent-button";
import { resolveSessionPlaceholder } from "../../ui/session-placeholder";
import { SaveProjectPlanDialog } from "../../ui/save-project-plan-dialog";
import { SnippetQuickCreateDialog } from "../../ui/snippet-quick-create-dialog";
import { TimelineDialog } from "../../ui/timeline-dialog";
import { toast } from "../../ui/toast";
import { unreadReplyStart } from "../../ui/unread-reply-start";
import { openParallelComposer } from "../composer/parallel-run";
import { answerRunActions } from "../multirun/real-modules";
import { answerForkProject, resolveParentSession, resolvePromptSession } from "./chat-data";
import type { ChatData } from "./chat-data";
import { createPromptNavigation } from "./prompt-navigation";
import { createWorkStatusCard } from "./work-status-card";
import { phoneSurface } from "../../host/phone-surface";

export type ChatComposerInput = {
  sessionId: Accessor<string>;
  directory: Accessor<string | null>;
  active: Accessor<boolean>;
  working: Accessor<boolean>;
  scrollToBottomOnSend: () => void;
  send: (message: TranscriptMessage) => Promise<void>;
  /** The open floating panel over the composer (the history search or the btw panel) and how far it reaches above it, or null when none shows. */
  onFloatingPanelClearance: (clearance: FloatingPanelClearance | null) => void;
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
type ActionRow = Extract<Row, { kind: "user" | "footer" }>;
const hasActionText = (row: ActionRow) => row.kind === "user" ? row.partId !== null : row.hasText;

type SearchResults = NonNullable<ChatSearchBarProps["searchResults"]>;
type SearchScrollNode = NonNullable<ChatSearchBarProps["scrollNode"]>;
const SEARCH_PAGE_SIZE = 200;
const SEARCH_MAX_PAGES = 5;

// React's toHighlightTerms (components/chat/search/chatSearchHighlight.ts); that module is not admitted.
const toHighlightTerms = (query: string): string[] => query
  .trim()
  .split(/\s+/)
  .filter((term) => Array.from(term).length >= MIN_QUERY_TERM_LENGTH)
  .map((term) => term.toLowerCase());

// React's ChatSearchBar: the too-short guard, then loadAllHits (up to 5 pages of 200, oldest first).
const loadSearchHits: SearchResults = async ({ query, sessionId, signal }): Promise<Awaited<ReturnType<SearchResults>>> => {
  if (!isSearchableQuery(query)) return { status: "too-short" };
  const hits: MessageSearchHit[] = [];
  let before: string | null = null;
  for (let page = 0; page < SEARCH_MAX_PAGES; page += 1) {
    const result = await searchMessages({ query, sessionId, order: "asc", limit: SEARCH_PAGE_SIZE, before, signal });
    if (result.status === "unavailable") return { status: "unavailable" };
    if (result.status === "query-too-short") return { status: "too-short" };
    hits.push(...result.hits);
    if (!result.next) break;
    before = result.next;
  }
  return { status: "ready", hits, terms: toHighlightTerms(query) };
};

const digestRules = { empty: EMPTY_DIGEST_DRAFT, isDecided, keepDigestItems, sendsOnLastChoice };

const REMEMBERED_OLDER_PAGES = 10;

export function ChatColumn(props: ChatColumnProps & { data: ChatData }) {
  const data = props.data;
  const transcript = createTranscriptStore(data.source);
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const active = () => props.active ?? true;
  const hasSession = memo(() => props.sessionId !== null && props.sessionId !== "");
  const searchEnabled = select(useUIStore, (state) => state.messageSearchEnabled);
  const shortcutOverrides = select(useUIStore, (state) => state.shortcutOverrides);
  const timelineOpen = select(useUIStore, (state) => state.isTimelineDialogOpen);
  // React's isDesktopExpandedInput (ChatContainer): the expanded composer fills the column and
  // the transcript steps aside. Phones expand inside the composer instead.
  const expandedInput = select(useUIStore, (state) => state.isExpandedInput && platform.idiom !== "phone");
  const allowPromptingSubagents = select(useUIStore, (state) => state.allowPromptingSubagentSessions);
  const focused = signal(false);
  const pressedInside = signal(false);
  const atEnd = signal(true);
  const scrolledOffTop = signal(false);
  const selectedMessages = signal<ReadonlySet<string> | null>(null);
  const timeFormat = select(useUIStore, (state) => state.timeFormatPreference);
  const snippets = select(useSnippetsStore, (state) => state.snippets);
  const timelineHasLayout = signal(false);
  const search = signal<{ sessionId: string; request: number } | null>(null);
  let request = 0;
  let shown: string | null = null;

  const opened = memo(() => data.opened().session);
  const loaded = memo(() => data.opened().loaded && data.opened().session === props.sessionId);
  const hasOlder = memo(() => loaded() && data.opened().hasOlder === true);
  const loadingOlder = memo(() => loaded() && data.opened().loadingOlder === true);
  const empty = memo(() => transcript.rows().length === 0);
  // A turn is in flight when the last conversation message is an assistant one without `completed`.
  // The engine's own busy change does not always reach the web transcript, while the streamed parts
  // always do, so this is the signal the transcript can be trusted for.
  const openTurnInFlight = memo(() => {
    void transcript.rows();
    const last = transcript.lastConversationMessage();
    return last?.role === "assistant" && last.completed == null;
  });
  const working = memo(() => transcript.busy() || openTurnInFlight());
  // The model writing the answer in flight, for the status row's "<model> is composing".
  const streamingModel = memo(() => {
    if (!openTurnInFlight()) return null;
    void transcript.rows();
    const last = transcript.lastConversationMessage();
    if (!last?.providerId || !last.modelId) return null;
    return { providerId: last.providerId, modelId: last.modelId };
  });
  // Publish it as the session status so the composer's Stop, the status row and the sidebar's
  // active-turn mark follow (the native session list can keep the row idle for a running turn).
  effect(() => {
    const sessionId = props.sessionId ?? null;
    const streaming = working() || openTurnInFlight();
    untracked(() => {
      setStreamingSession(sessionId, streaming);
      // The sidebar row's elapsed time reads React's activity-timing store, which React feeds from
      // its event layer; the transcript's own turn boundaries feed it here, so the active-turn
      // duration appears for a turn this client did not start.
      if (sessionId) applySessionActivityTimingMutations([{ type: "observe", sessionId, phase: streaming ? "active" : "settled" }]);
    });
    return () => {
      if (sessionId) untracked(() => setStreamingSession(sessionId, false));
    };
  });
  const waitingPage = memo(() => {
    if (!working()) return null;
    const rows = transcript.rows();
    for (let i = rows.length - 1; i >= 0; i -= 1) {
      const row = rows[i];
      if (row.kind === "user") break;
      if (row.kind === "page" && row.waits) return row;
    }
    return null;
  });
  const contextsOf = createMessageContexts({
    sessionId: () => (loaded() ? props.sessionId : null),
    directory: () => props.directory,
    prompts: transcript.prompts,
    load: data.contexts,
  });
  const record = select(useGlobalSessionsStore, (state) => (props.sessionId ? state.entityById.get(props.sessionId) : undefined));
  const parentSession = memo(
    () => resolveParentSession(data.sessions(), props.sessionId, props.directory, record()),
    (a, b) => a?.id === b?.id && a?.directory === b?.directory && a?.title === b?.title,
  );
  const promptSession = memo(
    () => resolvePromptSession(data.sessions(), props.sessionId, record()),
    (a, b) => a?.metadata === b?.metadata && a?.parentID === b?.parentID,
  );
  const initError = memo(() => {
    const message = data.connectionError();
    return message === null ? undefined : { type: "init" as const, message };
  });
  const promptReadOnly = memo(() => resolveChatPromptReadOnly(promptSession(), allowPromptingSubagents(), false));

  let view: TranscriptView | null = null;
  let composer: ViewRef | null = null;
  // `decided` turns true once the entry's position is resolved: until then the scroll
  // position is the open's, not the reader's, and is not remembered on leaving.
  let entry: { sessionId: string; key: string; decided: boolean; since: number | undefined; taken?: boolean; olderPages?: number; loadingOlder?: boolean } | null = null;

  const enterEntry = (sessionId: string) => {
    beginSessionVisit(sessionId);
    const recorded = useGlobalSessionsStore.getState().entityById.has(sessionId) ? { baseline: readVisitBaseline(sessionId) } : null;
    const row = data.sessions().find((candidate) => candidate.id === sessionId);
    entry = { sessionId, key: sessionScrollKey(sessionId, props.directory), decided: false, since: visitBaseline(recorded, row) };
  };

  const leaveEntry = () => {
    if (!entry) return;
    endSessionVisitSoon(entry.sessionId);
    if (!entry.decided || !view) return;
    rememberOutgoingSessionScrollPosition(entry.key, view.atEnd(), view.anchor());
  };

  const showEntryPosition = () => {
    const current = entry;
    const shownView = view;
    if (!current || !shownView || current.sessionId !== props.sessionId
      || !timelineHasLayout() || !loaded() || transcript.rows().length === 0) return;
    const link = peekMessageFocus(current.sessionId);
    if (link) {
      current.decided = true;
      current.taken = true;
      const row = link.messageId === null ? -1 : transcript.rowOfMessage(link.messageId);
      if (row >= 0) {
        // React gives linked messages the same clearance below the top fade as unread replies.
        transcript.scrollToRowAt(row, UNREAD_REPLY_TOP_GAP);
        markMessageFocusShown(link);
      } else {
        transcript.scrollToEnd();
      }
      settleMessageFocus(link);
      return;
    }
    if (current.decided) return;
    const row = data.sessions().find((candidate) => candidate.id === current.sessionId);
    const working = transcript.busy() || row?.busy === true;
    const unread = unreadReplyStart(transcript.unreadReply(current.since, working), transcript.indexOfRowKey);
    const remembered = readSessionScrollPosition(current.key);
    if (unread) {
      current.decided = true;
      void shownView.endPosition().then((end) => {
        if (entry !== current || current.taken) return;
        if (opensAtUnreadStart(unread.index, end)) shownView.scrollToRow(unread.index, UNREAD_REPLY_TOP_GAP);
        else if (remembered && transcript.indexOfAnchor(remembered) >= 0) shownView.holdAnchor(remembered);
      });
      return;
    }
    const index = remembered ? transcript.indexOfAnchor(remembered) : -1;
    if (current.loadingOlder) return;
    const reload = data.loadOlder;
    if (remembered && index < 0 && reload && data.opened().hasOlder === true && (current.olderPages ?? 0) < REMEMBERED_OLDER_PAGES) {
      current.olderPages = (current.olderPages ?? 0) + 1;
      current.loadingOlder = true;
      void reload(current.sessionId).catch(() => undefined).then(() => {
        current.loadingOlder = false;
        if (entry === current && !current.taken && !current.decided) showEntryPosition();
      });
      return;
    }
    current.decided = true;
    if (remembered && index >= 0) shownView.holdAnchor(remembered);
    else void shownView.endPosition();
  };

  // React's useChatTimelineScroll takeViewport: a pending entry position no longer applies.
  const takeEntryViewport = () => {
    if (!entry) return;
    entry.decided = true;
    // A pending unread-reply measurement (showEntryPosition) must not move the view afterwards.
    entry.taken = true;
  };

  // A local send or an explicit jump takes precedence over a pending unread measurement.
  const resumeLatest = () => {
    takeEntryViewport();
    transcript.scrollToEnd();
  };

  const loadOlder = data.loadOlder;
  const history = loadOlder ? {
    hasOlder,
    loading: loadingOlder,
    testID: part("load-older"),
    loadOlder: () => {
      const sessionId = props.sessionId;
      if (!sessionId || !hasOlder() || loadingOlder()) return;
      takeEntryViewport();
      void loadOlder(sessionId).catch((error) => console.warn("[history] Could not load older messages:", error));
    },
  } : undefined;

  // React's giveUp: a message whose match is not drawn is still brought into view.
  const showMessageOf = (request: Parameters<SearchScrollNode["showSearchMatch"]>[0]) => {
    const messageId = request.target.messageId;
    const row = transcript.rowOfMessage(messageId);
    const rowKey = row >= 0 ? transcript.rows()[row]?.key : undefined;
    if (rowKey === undefined) return;
    request.takeViewport();
    if (view) view.holdAnchor({ rowKey, messageId, offsetTop: UNREAD_REPLY_TOP_GAP });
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
      const release = view?.holdMatch({ rowKey, messageId, offsetTop: UNREAD_REPLY_TOP_GAP }, match) ?? noop;
      if (!view) transcript.scrollToRowAt(row, UNREAD_REPLY_TOP_GAP);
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

  // Browser List spares retain their row trees for reuse. Keep that pool within one opened session.
  const transcriptOwners = () => {
    if (platform.os !== "web") return ["native"];
    const sessionId = transcript.session()?.id;
    return sessionId ? [sessionId] : [];
  };
  const mountTranscript = () => {
    let ownedView: TranscriptView | null = null;
    cleanup(() => {
      if (view === ownedView) view = null;
    });
    const opensAtRemembered = untracked(() => {
      const sessionId = props.sessionId;
      return sessionId !== null && readSessionScrollPosition(sessionScrollKey(sessionId, props.directory)) !== null;
    });
    return (
      <Transcript
        onUserScroll={takeEntryViewport}
        store={transcript}
        phone={phoneSurface()}
        expandTables={!phoneSurface()}
        filePanelDirectory={() => props.directory ?? ""}
        openSession={props.openSession}
        gutterPx={phoneSurface() ? () => Math.max(12, Math.min(16, windowSize().width * 0.025)) : undefined}
        contextsOf={contextsOf}
        initialScrollAtEnd={!opensAtRemembered}
        onAtEndChange={atEnd.set}
        onScrolledChange={scrolledOffTop.set}
        floor={() => composer}
        tailReserve={TAIL_RESERVE + (panelClearance()?.tailReserve ?? 0)}
        onView={(next) => {
          ownedView = next;
          view = next;
        }}
        onTopTurn={promptNavigation.onTopTurn}
        history={history}
        renderActions={data.messageActions ? renderActions : undefined}
        isPromptSelected={(messageId) => selectedMessages()?.has(messageId) ?? false}
        promptSelectionMode={() => selectedMessages() !== null}
        onTogglePromptSelection={toggleSelection}
        selectionOf={selectionOf}
        selectionMenu
      />
    );
  };
  const workStatus = createWorkStatusCard({
    sessionId: () => props.sessionId,
    directory: () => props.directory,
    working,
    repositoryEnabled: () => !isChatDirectoryPath(props.directory ?? undefined),
    sources: data.workStatus,
    testID: props.testID,
  });

  transcript.follow();
  cleanup(() => {
    leaveEntry();
    // A pending entry scroll (showEntryPosition's then) must not reach a disposed store.
    entry = null;
    transcript.dispose();
  });

  effect(() => {
    const sessionId = props.sessionId;
    if (sessionId && untracked(opened) !== sessionId) untracked(() => data.openSession(sessionId));
  });
  effect(() => {
    const current = opened();
    if (!current || current !== props.sessionId || current === shown) return;
    shown = current;
    untracked(() => {
      leaveEntry();
      enterEntry(current);
      view?.resetPosition();
      transcript.open();
    });
  });
  effect(() => {
    if (!timelineHasLayout() || !loaded() || transcript.rows().length === 0) return;
    const frame = requestAnimationFrame(() => untracked(showEntryPosition));
    return () => cancelAnimationFrame(frame);
  });
  effect(() => subscribeMessageFocus(() => untracked(showEntryPosition)));
  effect(() => {
    if (!hasSession() && props.onAutoOpenDraft && !data.connectionError()) untracked(() => props.onAutoOpenDraft?.());
  });
  effect(() => {
    props.sessionId;
    search.set(null);
    selectedMessages.set(null);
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
      search.set({ sessionId, request: ++request });
    }, { when: "always", overFocused: focused() });
    return () => {
      dispose();
      trace("chat-focus", "find-unbind", { session: sessionId, t: Date.now() });
    };
  });

  const placeholder = memo(() => resolveSessionPlaceholder({
    testID: part("placeholder"),
    draftOpen: false,
    draftPresentationExiting: false,
    useCompactDraftLayout: platform.idiom === "phone",
    isDesktopExpandedInput: expandedInput(),
    isSessionHydrating: !loaded(),
    messageCount: empty() ? 0 : 1,
    showsCachedRows: false,
    sessionIsWorking: working(),
    spaceStopped: false,
    effectiveSessionDirectory: props.directory ?? undefined,
    loadStatus: loaded() ? "ready" : "loading",
    authSessionExpired: false,
    retrySessionLoad: () => {
      const sessionId = props.sessionId;
      if (sessionId) data.openSession(sessionId);
    },
  }));
  const showsPlaceholder = memo(() => placeholder() !== null && placeholder() !== undefined);
  let firstFrameReported = false;
  effect(() => {
    const notify = props.onFirstTranscriptFrame;
    if (!notify || firstFrameReported || !loaded() || showsPlaceholder() || !timelineHasLayout()) return;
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
    testID: part("navigator"),
  });
  const composerInset = signal(0);
  // React's floating panel clearance: the end fade, the list's tail and the riders make room for it.
  const panelClearance = signal<FloatingPanelClearance | null>(null);
  const statusOverlay = useHook(() => useStatusOverlayHeight());

  const stopSession = async (sessionId: string) => {
    try {
      await data.abort(sessionId);
    } catch (error) {
      console.error("[chat] abort failed", error);
    }
  };

  const actionScope = () => {
    const { sessionId, directory } = props;
    const actions = data.messageActions;
    if (!sessionId || !directory || !actions || opened() !== sessionId) return null;
    const runtimeIsCurrent = captureRuntimeInstance();
    const runtimeBase = getRuntimeApiBaseUrl();
    return { sessionId, directory, actions, isCurrent: () => runtimeIsCurrent()
      && getRuntimeApiBaseUrl() === runtimeBase && props.sessionId === sessionId
      && props.directory === directory && entry?.sessionId === sessionId };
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
  const canUseProjectPlanActions = platform.desktop && host.params.layout !== "phone";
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
  effect(() => {
    const plan = answerPlan();
    if (plan && !plan.scope.isCurrent()) answerPlan.set(null);
    const comparison = answerComparison();
    if (comparison && !comparison.scope.isCurrent()) answerComparison.set(null);
  });
  const revertDialog = signal<{ scope: NonNullable<ReturnType<typeof actionScope>>; messageId: string } | null>(null);
  const reverting = signal(false);
  effect(() => {
    const target = revertDialog();
    if (target && !target.scope.isCurrent()) revertDialog.set(null);
  });
  const confirmRevert = async () => {
    const target = revertDialog();
    const revert = target?.scope.actions.revert;
    if (!target || !revert || !target.scope.isCurrent() || reverting()) return;
    const { scope, messageId } = target;
    reverting.set(true);
    try {
      const result = await revert(scope.sessionId, messageId, scope.directory, working(), scope.isCurrent);
      if (scope.isCurrent() && result.filesUnchanged) toast.warning(t("chat.revert.toast.filesUnchanged"));
      if (revertDialog() === target) revertDialog.set(null);
    } catch {
      if (scope.isCurrent()) toast.error(t("chat.revert.toast.failed"));
    } finally {
      reverting.set(false);
    }
  };
  const answerForkPending = signal(false);
  const answerForkCatalog = useHook(() => useRemoteCatalogDirectory(answerFork()?.scope.directory ?? null));
  const answerForkIsGitRepo = useHook(() => useIsGitRepo(answerFork()?.projectDirectory ?? null));
  let forkPending = false;
  effect(() => {
    const dialog = answerFork();
    if (dialog && !dialog.scope.isCurrent()) answerFork.set(null);
  });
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
  const readActionText = async (scope: NonNullable<ReturnType<typeof actionScope>>, row: ActionRow, wholeTurn = false) => {
    const ids = wholeTurn && row.kind === "footer" ? transcript.assistantMessageIds(row.turnId) : [row.messageId];
    const texts = await Promise.all(ids.map((id) => scope.actions.readText(scope.sessionId, id, scope.directory)));
    return scope.isCurrent() ? texts.filter(Boolean).join("\n\n") : "";
  };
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
  const toggleSelection = (messageId: string) => {
    const keys = new Set(selectedMessages());
    if (keys.has(messageId)) keys.delete(messageId);
    else keys.add(messageId);
    selectedMessages.set(keys);
  };
  // The answer a turn's selection checkbox stands for: the turn's footer row names the assistant
  // message React's message selection keys on.
  const answerMessageByTurn = memo(() => {
    const byTurn = new Map<string, string>();
    for (const row of transcript.rows()) if (row.kind === "footer") byTurn.set(row.turnId, row.messageId);
    return byTurn;
  });
  const selectionOf = (unit: { kind: "prompt"; messageId: string } | { kind: "answer"; turnId: string }) => {
    const keys = selectedMessages();
    if (keys === null) return null;
    const messageId = unit.kind === "prompt" ? unit.messageId : answerMessageByTurn().get(unit.turnId) ?? null;
    if (!messageId) return null;
    return { selected: keys.has(messageId), toggle: () => toggleSelection(messageId) };
  };
  const selectionBar = {
    get selectedCount() { return selectedMessages()?.size ?? 0; },
    copyOnly: true,
    onEnd: () => selectedMessages.set(null),
    exportSelection: async () => {
      const scope = actionScope();
      const keys = selectedMessages();
      if (!scope || !keys?.size) return "stale" as const;
      const chosen = transcript.rows().filter((row): row is ActionRow =>
        (row.kind === "user" || row.kind === "footer") && keys.has(row.messageId));
      const texts = await Promise.all(chosen.map((row) => readActionText(scope, row, true)));
      if (!scope.isCurrent() || selectedMessages() !== keys) return "stale" as const;
      const stillPresent = new Set(chosen.flatMap((row, index) => texts[index] ? [row.messageId] : []));
      if (stillPresent.size !== keys.size) {
        selectedMessages.set(stillPresent);
        return "missing" as const;
      }
      if (await Clipboard.writeText(texts.join("\n\n---\n\n")) === "failed") return "copyFailed" as const;
      if (scope.isCurrent() && selectedMessages() === keys) selectedMessages.set(null);
      return "done" as const;
    },
  };
  const renderActions = (row: Accessor<ActionRow>, visible: Accessor<boolean>) => () => {
    const message = row();
    if (!props.directory || !props.sessionId || (message.kind === "user" && !hasActionText(message) && !message.files.length)) return null;
    const prompt = message.kind === "user";
    const review = () => isReviewSession(promptSession());
    const showBranchExtras = () => !prompt && canUseProjectPlanActions && !review();
    const planProject = () => !prompt && canUseProjectPlanActions && !review()
      ? answerForkProject(props.sessionId ?? "", props.directory ?? "")
      : null;
    const pinned = () => pins().has(row().messageId);
    const onPin = async () => {
      const scope = actionScope();
      if (!scope) return;
      const { messageId, created, kind } = row();
      try {
        await scope.actions.setPin(scope.sessionId, scope.directory,
          { id: messageId, createdAt: created, role: kind === "user" ? "user" : "assistant" }, !pinned());
      } catch {
        if (scope.isCurrent()) toast.error(t("chat.messageBody.actions.contextPinFailed"));
      }
    };
    const onFork = async () => {
      const scope = actionScope();
      if (!scope || forkPending) return;
      forkPending = true;
      try {
        const fork = await scope.actions.fork(scope.sessionId, row().messageId, scope.directory, !prompt, scope.isCurrent);
        if (fork && scope.isCurrent()) props.openSession(fork.id, fork.directory || scope.directory);
      } catch {
        if (scope.isCurrent()) toast.error(t("chat.chatInput.toast.forkFailed"));
      } finally {
        forkPending = false;
      }
    };
    return <TranscriptRowActions
      prompt={prompt}
      timestamp={prompt && message.created > 0 ? formatMessageTimestamp(message.created, timeFormat()) : undefined}
      answerTimestamp={!prompt && message.timestamp > 0 ? () => formatMessageTimestamp(message.timestamp, timeFormat()) : undefined}
      visible={visible()}
      selected={selectedMessages()?.has(row().messageId) ?? null}
      onSelect={() => toggleSelection(row().messageId)}
      copyIdentity={JSON.stringify([props.sessionId, props.directory, row().messageId])}
      onCopy={hasActionText(message) ? async (inline) => {
        const scope = actionScope();
        if (!scope) return false;
        try {
          const text = await readActionText(scope, row(), true);
          if (!text || !scope.isCurrent()) return false;
          const result = await Clipboard.writeText(text);
          if (!scope.isCurrent()) return false;
          if (result === "failed") throw new Error("Clipboard write failed");
          if (!inline) toast.success(t("chat.messageBody.toast.copied"));
          return true;
        } catch {
          if (scope.isCurrent()) toast.error(t("chat.messageSelection.toast.copyFailed"));
          return false;
        }
      } : undefined}
      onCopyLink={!prompt && isLinkIdentifier(props.sessionId) && isLinkIdentifier(message.messageId) ? () => {
        const scope = actionScope();
        if (scope) void copyMessageLink(scope.sessionId, row().messageId);
      } : undefined}
      planProjectAvailable={Boolean(planProject())}
      onSaveAsPlan={!prompt && canUseProjectPlanActions && !review() ? () => {
        const scope = actionScope();
        const project = planProject();
        if (!scope || !project) return;
        void withText(row(), (text) => {
          if (scope.isCurrent()) answerPlan.set({ scope, project: { id: project.id, path: project.path }, text });
        }, () => t("chat.messageBody.toast.savePlanFailed"));
      } : undefined}
      onAskOtherModels={showBranchExtras() && !message.turnId.startsWith("head:") ? () => void openAnswerComparison(row().turnId) : undefined}
      onMultiRun={showBranchExtras() ? () => void withText(
        row(), (text) => openParallelComposer(`${MULTIRUN_EXECUTION_FORK_PROMPT_META_TEXT}\n\n${text}`),
        () => t("rightSidebar.contextNotesTodo.toast.createSessionFailed"),
      ) : undefined}
      onSnippet={prompt && hasActionText(message) ? () => void withText(row(), (content) => { useSnippetsStore.getState().openQuickCreate({ content }); },
        () => t("settings.snippets.page.toast.saveFailed")) : undefined}
      pinned={pinned()}
      onPin={row().created > 0 && !promptReadOnly() && (prompt || hasActionText(message)) ? onPin : undefined}
      onRevert={prompt && !promptReadOnly() && !review() && data.messageActions?.revert
        ? () => {
          const scope = actionScope();
          if (scope && !reverting()) revertDialog.set({ scope, messageId: row().messageId });
        } : undefined}
      onFork={!promptReadOnly() && !review() ? onFork : undefined}
      onStartFromAnswer={!prompt && !promptReadOnly() && !review() && data.messageActions?.startFromAnswer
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
    />;
  };

  const composerInput: ChatComposerInput = {
    sessionId: () => props.sessionId ?? "",
    directory: () => props.directory,
    active: () => active() && selectedMessages() === null,
    working,
    scrollToBottomOnSend: resumeLatest,
    send: (message) => {
      const sessionId = props.sessionId;
      return sessionId ? transcript.send(sessionId, message) : Promise.reject(new Error("No session is open"));
    },
    onFloatingPanelClearance: panelClearance.set,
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
            {() => {
              const sessionId = props.sessionId;
              return untracked(() => (
                <LeadDigestRow
                  testID={part("lead-digest")}
                  sessionId={sessionId}
                  directory={props.directory ?? undefined}
                  session={record() ?? null}
                  draftRules={digestRules}
                  sendLeadReply={sendLeadReply}
                  dismissLeadSuggestions={dismissLeadSuggestions}
                />
              ));
            }}
            {showsPlaceholder() && !expandedInput() ? placeholder() : null}
            <View
              testID={part("timeline")}
              class={showsPlaceholder() || expandedInput() ? "hidden" : "relative min-h-0 flex-1"}
              onLayout={({ bounds }) => timelineHasLayout.set(bounds.size.height > 0)}
            >
              <Each of={transcriptOwners()} key={(owner) => owner}>{mountTranscript}</Each>
              {() => scrolledOffTop() ? <ChatScrollFadeTop testID={part("fade-top")} /> : null}
              <ChatScrollFadeEnd
                testID={part("fade-end")}
                composerInset={composerInset() + (panelClearance()?.clearance ?? 0)}
                liveTail={working() && atEnd()}
                statusRowClearance={working() ? statusOverlay().composerOverlayHeight : 0}
              />
              {promptNavigation.rail()}
            </View>
            {search()?.sessionId === props.sessionId && searchEnabled() && props.sessionId ? (
              <View testID={part("search")} class="absolute end-3 top-2 z-20" style={{ pointerEvents: "box-none" }}>
                <ChatSearchBar
                  sessionId={props.sessionId}
                  scrollNode={searchScrollNode}
                  searchResults={loadSearchHits}
                  focusRequest={search()?.request ?? 0}
                  onTakeViewport={takeEntryViewport}
                  onClose={() => search.set(null)}
                />
              </View>
            ) : null}
            <ComposerSlot
              testID={part("composer")}
              attachComposerSlot={(node) => {
                composer = node;
              }}
              renderChatInput={props.renderComposer ? () => (
                <>
                  {() => {
                    const staged = transcript.revert();
                    if (!staged || !props.sessionId || !data.messageActions?.restore) return null;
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
                  }}
                  {props.renderComposer?.(composerInput)}
                </>
              ) : undefined}
              floatingComposer={!expandedInput()}
              floatingPanelClearance={panelClearance()?.clearance ?? 0}
              onLayout={({ bounds }) => composerInset.set(Math.round(bounds.size.height))}
              onStatusOverlayNode={(node) => statusOverlay().onStatusOverlayNode(node)}
              onStatusOverlayLayout={(event) => statusOverlay().onStatusOverlayLayout(event)}
              isDesktopExpandedInput={expandedInput()}
              draftLayoutVisible={false}
              useCompactDraftLayout={platform.idiom === "phone"}
              draftPresentationExiting={false}
              showRiders={!expandedInput() && !showsPlaceholder() && !empty()}
              showScrollToBottom={!atEnd()}
              sessionIsWorking={working()}
              streamingModel={streamingModel()}
              waitingPageStatus={waitingPage()}
              onResumeToLatest={resumeLatest}
              userOwnsScroll={!atEnd()}
              promptReadOnly={promptReadOnly()}
              messageSelectionActive={selectedMessages() !== null}
              selectionBar={selectionBar}
              currentSessionId={props.sessionId}
              directory={props.directory ?? undefined}
              isMobile={platform.idiom === "phone"}
              permissionCount={0}
              spaceArchiveName={null}
              sessionStatusType={working() ? "busy" : "idle"}
              active={active()}
              operatorChild={isOperatorChildSession(promptSession())}
              onAbortOperation={stopSession}
              scrollToBottomOnSend={resumeLatest}
            />
            {/* React's one app-level host reads useSnippetsStore.quickCreate: the # picker's
                "Add new snippet" and a message's "Save as snippet" both request it there. Keeping a
                local request here made this host ignore the picker's, so the dialog never showed. */}
            <SnippetQuickCreateDialog
              snippets={snippets()}
              loadSnippets={snapshot(useSnippetsStore).loadSnippets}
              createSnippet={snapshot(useSnippetsStore).createSnippet}
            />
            {() => revertDialog() ? (
              <Dialog open onOpenChange={(open) => { if (!open && !reverting()) revertDialog.set(null); }}>
                <DialogContent testID={part("revert-dialog")}>
                  <DialogHeader><DialogTitle>{t("chat.messageBody.actions.revertAria")}</DialogTitle></DialogHeader>
                  <View class="flex-row justify-end gap-2">
                    <Button variant="ghost" disabled={reverting()} label={t("dialog.common.actions.cancel")} onPress={() => revertDialog.set(null)} />
                    <Button testID={part("confirm-revert")} variant="destructive" disabled={reverting()} label={t("chat.revertPopover.revert")} onPress={() => void confirmRevert()} />
                  </View>
                </DialogContent>
              </Dialog>
            ) : null}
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
            <TimelineDialog
              testID={part("timeline-dialog")}
              open={timelineOpen()}
              onOpenChange={(open) => snapshot(useUIStore).setTimelineDialogOpen(open)}
              onScrollToMessage={(messageId) => Promise.resolve(transcript.revealMessage(messageId))}
              onResumeToLatest={resumeLatest}
              onScrollByTurnOffset={promptNavigation.scrollByTurnOffset}
              canLoadEarlier={history?.hasOlder()}
              isLoadingEarlier={history?.loading()}
              onLoadEarlier={history?.loadOlder}
              forkFromMessage={forkFromTimeline}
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
