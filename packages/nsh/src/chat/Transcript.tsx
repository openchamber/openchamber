import { cleanup, computed, effect, List, signal, untracked, View } from "nsh";
import type { Accessor, JSX, ListRef, ScrollEvent, ViewRef, WheelEvent } from "nsh";
import { Perf } from "openchamber-native";

import { openSessionLink } from "@/lib/router/openSessionFromRoute";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { useUIStore } from "@/stores/useUIStore";
import { createTranscriptSelection, liveSelectionMenuProps, useGuestSelectionActions } from "./live-selection";
import { TextSelectionMenu } from "../ui/text-selection-menu";

import { touchType } from "../host/touch-type";
import { select } from "../state/bind";
import { subscribeRuntimeEndpointChanged } from "../state/runtime-switch";
import type { ShownTranscript } from "../stores/kept-transcript";
import type { PartMatch } from "../stores/transcript-search";
import { ChatHistoryHeader } from "../ui/chat-history-header";
import { rem } from "../ui/root-size";
import type { ScrollGeometry } from "../ui/scroll-shadow";
import { createHoverPause } from "./hover-pause";
import { holdMatchInMiddle } from "./match-hold";
import { ANCHOR_HOLD_MAX_FRAMES, ANCHOR_HOLD_STABLE_FRAMES } from "./open-position";
import type { ListPosition, RowAnchor } from "./open-position";
import { NoticeRow } from "./NoticeRow";
import { OriginRow } from "./OriginRow";
import type { RunRewind } from "./RunActions";
import { PageRow } from "./PageRow";
import type { Row } from "./rows";
import type { PromptContext } from "./message-contexts";
import { OpenSession } from "../ui/tool-result-parts";
import { createPromptFilePreview } from "./prompt-file-preview";
import { createPromptLinkChips } from "./prompt-link-chips";
import { pendingPromptText } from "./pending-prompts";
import { drawByKind } from "./draw-by-kind";
import { FoldRow, FooterRow, GroupRow, ReasoningRow, TextRow, ToolRow, UserRow } from "./TranscriptRows";
import type { RowSelection } from "./TranscriptRows";
import type { TranscriptTableExpansion } from "./part-text";
import { createRowMotions } from "./row-motion";
import { browserFrame, createEndFollow, type EndGeometry } from "./follow-end";
import type { LiveUiBlocks } from "./live-ui-block";
import { createUiBlockAnswers } from "./ui-block-answers";
import { givenProps } from "../ui/given-props";

const asUser = (row: Row) => (row.kind === "user" ? row : null);
const asOrigin = (row: Row) => (row.kind === "origin" ? row : null);
const asFold = (row: Row) => (row.kind === "fold" ? row : null);
const asGroup = (row: Row) => (row.kind === "group" ? row : null);
const asTool = (row: Row) => (row.kind === "tool" ? row : null);
const asReasoning = (row: Row) => (row.kind === "reasoning" ? row : null);
const asText = (row: Row) => (row.kind === "text" ? row : null);
const asNotice = (row: Row) => (row.kind === "notice" ? row : null);
const asPage = (row: Row) => (row.kind === "page" ? row : null);
const asFooter = (row: Row) => (row.kind === "footer" ? row : null);

const ANSWER_TOP = 4;
const FOLLOW_ANY_DISTANCE = 1_000_000;
export const TAIL_RESERVE = 208;
/** The rows' width where the gutter takes its full 1.5rem: the message column, whatever the chat width setting says. */
export const messageColumnWidth = () => rem(45);
const chatColumnWidth = () => rem(48);
const SELECTION_GUTTER = 40;
const HISTORY_REACH_VIEWPORTS = 2;
const ALIGNED_WITHIN = 1;
const SCROLLED_OFF_TOP = 1;
const PAGE_NOTE_GAP = 12;
const NO_CONTEXTS: readonly PromptContext[] = [];
const NO_EXPANDED_TABLES: string[] = [];
const BLOCK_REVEAL_FRAMES = 12;
const BLOCK_TOP_GAP = 48;

export type TranscriptView = {
  endPosition: () => Promise<ListPosition | null>;
  scrollToRow: (index: number, viewOffset: number) => void;
  /** Brings the anchor's row to its offset and holds it there while rows above it take their measured heights. */
  holdAnchor: (anchor: RowAnchor) => void;
  /** Brings a search match to the middle of what shows between the top fade and the composer; the result stops it. */
  holdMatch: (anchor: RowAnchor, match: PartMatch) => () => void;
  anchor: () => RowAnchor | null;
  atEnd: () => boolean;
  toEnd: () => void;
  showBlock: (block: ViewRef) => void;
  sent: () => void;
  resetPosition: () => void;
};

export function Transcript(props: {
  store: ShownTranscript;
  filePanelDirectory?: () => string;
  runRewind?: RunRewind;
  openSession?: (sessionId: string, directory: string | null) => void;
  topInset?: number;
  tailReserve?: number;
  gutter?: string;
  gutterPx?: (viewportWidth: number) => number;
  gutterInsideColumn?: boolean;
  /** The view floating over the list's end, the composer. */
  floor?: () => ViewRef | null;
  /** Read once, when the list is made; off when the owner restores a remembered position. */
  initialScrollAtEnd?: boolean;
  onAtEndChange?: (atEnd: boolean) => void;
  /** Whether the list has scrolled off its top, as React's `useScrollShadow` decides it (more than 1 pt), for the top fade. */
  onScrolledChange?: (scrolled: boolean) => void;
  /** The rows' laid-out height with the insets, for a host that sizes the list to its content (the btw panel). */
  onScrollGeometry?: (geometry: ScrollGeometry) => void;
  onView?: (view: TranscriptView | null) => void;
  /** The reader started a wheel or drag scroll: a pending entry position must not move the view afterwards. */
  onUserScroll?: () => void;
  /** The turn of the row at the top of the view, each time the reading position is measured. */
  onTopTurn?: (turnId: string | null) => void;
  history?: { hasOlder: Accessor<boolean>; loading: Accessor<boolean>; loadOlder: () => void; testID?: string };
  /** Below the rows, scrolling with them (React's MessageList `listFooter`). */
  pinEnd?: boolean;
  hidden?: () => boolean;
  footer?: () => JSX.Element;
  /** React's TextSelectionMenu over the answers' text (Comment, Ask, Add to chat), for the live chat. */
  selectionMenu?: boolean;
  /** The phone transcript: assistant answers take the mobile web's 16/26 prose. */
  phone?: boolean;
  /** The main desktop transcript lets a wide native table use the whole chat viewport. */
  expandTables?: boolean;
  /** The classes of each row's full-width backdrop: the chat's background unless the host draws its own surface. */
  rowClass?: string;
  peek?: boolean;
  testID?: string;
  contextsOf?: (messageId: string) => readonly PromptContext[];
  selecting?: () => boolean;
  /** React's gutter checkbox per selectable row: null while the transcript is not selecting messages. */
  selectionOf?: (unit: { kind: "prompt"; messageId: string } | { kind: "answer"; turnId: string }) => RowSelection | null;
  renderActions?: (row: Accessor<Extract<Row, { kind: "user" | "footer" }>>, visible: Accessor<boolean>) => JSX.Element;
}) {
  const viewportWidth = signal(0);
  const expandedTables = signal(new Map<string, string[]>());
  const tableExpansion: TranscriptTableExpansion = {
    width: () => Math.max(0, viewportWidth() - (props.gutterPx?.(viewportWidth()) ?? 24) * 2 - 2),
    keys: (partId) => expandedTables().get(partId) ?? NO_EXPANDED_TABLES,
    set: (partId, key, expanded) => expandedTables.update((previous) => {
      const keys = previous.get(partId) ?? NO_EXPANDED_TABLES;
      if (keys.includes(key) === expanded) return previous;
      const next = new Map(previous);
      const updated = expanded ? [...keys, key] : keys.filter((value) => value !== key);
      if (updated.length) next.set(partId, updated);
      else next.delete(partId);
      return next;
    }),
  };
  // Prompts pin only with React's stickyUserHeader setting (off by default, turnItem.ts): pinned
  // always, the first prompt sat over the end of the first reply and hid it.
  const stickyPrompts = select(useUIStore, (state) => state.stickyUserHeader === true);
  const store = props.store;
  const hidden = () => props.hidden?.() ?? false;
  const pageRuntimeGeneration = signal(0);
  cleanup(subscribeRuntimeEndpointChanged(() => pageRuntimeGeneration.update((value) => value + 1)));
  const history = props.history;
  const openNoticeSession = (sessionId: string) => {
    if (props.openSession) props.openSession(sessionId, null);
    else void openSessionLink(sessionId, null);
  };
  const openRowSession = (sessionId: string, directory: string | null) => {
    if (props.openSession) props.openSession(sessionId, directory);
    else useSessionUIStore.getState().setCurrentSession(sessionId, directory);
  };
  const guests = props.selectionMenu ? useGuestSelectionActions() : null;
  const selection = guests ? createTranscriptSelection(store) : undefined;
  const linkDirectory = () => props.filePanelDirectory?.() || store.session()?.directory || "";
  const filePreview = createPromptFilePreview(linkDirectory);
  const shownSessionId = computed(() => store.session()?.id);
  effect(() => {
    shownSessionId();
    props.hidden?.();
    untracked(() => {
      selection?.forget();
      filePreview.close();
    });
  });
  const uiBlockSession = () => store.session()?.id ?? null;
  const uiBlockDirectory = () => store.session()?.directory || null;
  const uiBlocks: LiveUiBlocks = {
    sessionId: uiBlockSession,
    directory: uiBlockDirectory,
    messageOf: store.ownerOfPart,
    revision: store.revision,
    answers: createUiBlockAnswers({ sessionId: uiBlockSession, directory: uiBlockDirectory, busy: store.busy, revert: store.revert }),
  };
  const initialScrollAtEnd = props.initialScrollAtEnd ?? true;
  const hovered = signal<{ key: string; turn: string; kind: "user" | "answer" } | null>(null);
  const nearStart = signal(true);
  let list: ListRef | undefined;
  let contentStart: ViewRef | undefined;
  let rowsEnd: ViewRef | undefined;
  let contentEnd: ViewRef | undefined;
  const cells = new Set<{ view: ViewRef; row: () => Row }>();
  let viewportHeight = 0;
  const placeOf = async (key: string) => {
    const cell = [...cells].find((item) => untracked(item.row).key === key);
    if (!cell || !list) return null;
    const [box, view] = await Promise.all([cell.view.measure(), list.measure()]);
    if (!box || !view) return null;
    return {
      top: box.pagePosition.y + box.bounds.size.height,
      viewportTop: view.pagePosition.y,
      viewportBottom: view.pagePosition.y + view.bounds.size.height,
    };
  };
  const motions = createRowMotions({
    viewportHeight: () => viewportHeight || 1000,
    place: placeOf,
  });
  let shownSession: string | null = null;
  cleanup(store.watchRows((previous, next, quiet) => {
    const id = untracked(store.session)?.id ?? null;
    const same = id === shownSession;
    shownSession = id;
    if (!same) motions.forget();
    untracked(() => motions.plan(previous, next, same && !quiet && list !== undefined));
  }));
  cleanup(motions.finishAll);
  const startPadding = () => props.topInset ?? (history ? 0 : 48);
  const endPadding = () => props.tailReserve ?? TAIL_RESERVE;
  const readEnd = async (replyKey: string | null): Promise<(EndGeometry & { content: number }) | null> => {
    if (!list || !contentStart || !rowsEnd || !contentEnd || untracked(store.rows).length === 0) return null;
    const reply = replyKey === null ? undefined : [...cells].find((cell) => untracked(cell.row).key === replyKey);
    const [view, start, rows, end, floor, box] = await Promise.all([
      list.measure(), contentStart.measure(), rowsEnd.measure(), contentEnd.measure(),
      props.floor?.()?.measure() ?? null, reply?.view.measure() ?? null,
    ]);
    if (!view || !start || !rows || !end) return null;
    const viewport = view.bounds.size.height;
    const top = start.pagePosition.y - startPadding();
    const bottom = end.pagePosition.y + endPadding();
    const visibleEnd = Math.min(view.pagePosition.y + viewport, floor?.pagePosition.y ?? Infinity);
    return {
      scroll: view.pagePosition.y - top,
      end: Math.max(0, bottom - top - viewport),
      content: bottom - top,
      viewport,
      footer: bottom - rows.pagePosition.y,
      hiddenBelow: rows.pagePosition.y - visibleEnd,
      reply: box && replyKey !== null
        ? { key: replyKey, top: box.pagePosition.y + ANSWER_TOP - top, bottom: box.pagePosition.y + box.bounds.size.height - top }
        : null,
    };
  };
  let geometryFrame: (() => void) | null = null;
  let geometryAsked = 0;
  let geometryReported = 0;
  cleanup(() => {
    geometryFrame?.();
    geometryReported = Infinity;
  });
  const reportGeometry = () => {
    const report = props.onScrollGeometry;
    if (!report || geometryFrame || geometryReported === Infinity) return;
    geometryFrame = browserFrame(() => {
      geometryFrame = null;
      const ticket = ++geometryAsked;
      void readEnd(null).catch(() => null).then((read) => {
        if (!read || ticket < geometryReported) return;
        geometryReported = ticket;
        report({ at: read.scroll, content: read.content, viewport: read.viewport });
      });
    });
  };
  const keepsEnd = signal(props.initialScrollAtEnd ?? true);
  const follow = createEndFollow({
    read: (replyKey) => readEnd(replyKey).catch(() => null),
    scrollTo: (offset) => list?.scrollToOffset({ offset, animated: false }),
    scrollToEnd: () => list?.scrollToEnd({ animated: false }),
    streamingReply: () => untracked(store.rows).findLast((row) => row.kind === "text" && row.live)?.key ?? null,
    running: () => untracked(store.running),
    keepEnd: keepsEnd.set,
    onAtEndChange: (next) => props.onAtEndChange?.(next),
    following: props.initialScrollAtEnd ?? true,
    pinned: props.pinEnd,
  });
  cleanup(follow.dispose);
  cleanup(() => { list = undefined; });
  const viewport = signal<ListRef | null>(null);
  effect(() => {
    store.running();
    untracked(follow.runningChanged);
  });
  let textSize = untracked(touchType);
  effect(() => {
    const next = touchType();
    if (next === textSize) return;
    textSize = next;
    untracked(follow.relaid);
  });
  let rowCount = 0;
  let footerHeight = 0;
  effect(() => {
    const count = store.rows().length;
    endPadding();
    const fewer = Math.min(0, count - rowCount);
    rowCount = count;
    untracked(() => follow.grew(fewer));
  });
  const toggle = (row: Row & { open: boolean }, change: () => void) => {
    if (!row.open) follow.expand();
    change();
  };
  const toggleFold = (row: Extract<Row, { kind: "fold" | "group" }>) => {
    if (row.kind === "group") motions.intendFold(row.key);
    else motions.intendStill();
    toggle(row, () => store.toggle(row));
  };

  // React's startPositionRestore: a jump lands on estimated heights, so the row is put
  // back each frame until it holds still, the user scrolls, or the time runs out.
  let hold: { cancel: () => void } | null = null;
  const stopHold = () => hold?.cancel();
  cleanup(stopHold);

  let lastSent = untracked(store.sentPrompt);
  effect(() => {
    const sent = store.sentPrompt();
    if (!sent || sent === lastSent) return;
    lastSent = sent;
    const index = untracked(() => store.rows().findIndex((row) => row.kind === "user" && row.messageId === sent));
    if (index >= 0) untracked(() => {
      stopHold();
      follow.sent();
    });
  });

  effect(() => {
    const request = store.scrollRequest();
    if (!request) return;
    untracked(stopHold);
    if ("end" in request) {
      untracked(follow.toEnd);
      return;
    }
    untracked(follow.release);
    list?.scrollToIndex({ index: request.index, animated: false, viewPosition: 0, viewOffset: request.viewOffset });
  });

  let anchor: RowAnchor | null = null;
  let measuring = 0;
  // A list emptied while the session switches has no reading position: the last one stands.
  const track = () => {
    if (store.rows().length === 0 || untracked(hidden)) return;
    const ticket = ++measuring;
    void list?.measureScrollPosition().then((position) => {
      if (ticket !== measuring || store.rows().length === 0 || untracked(hidden)) return;
      anchor = position ? store.anchorAt(position.index, -position.offset) : null;
      props.onTopTurn?.(position ? store.rows()[position.index]?.turnId ?? null : null);
    });
  };
  const holdAnchor = (target: RowAnchor) => {
    stopHold();
    follow.release();
    let finished = false;
    let frame: number | undefined;
    let frames = 0;
    let stable = 0;
    const own = {
      cancel: () => {
        if (finished) return;
        finished = true;
        cancelAnimationFrame(frame);
        if (hold === own) hold = null;
      },
    };
    hold = own;
    const align = (index: number) => list?.scrollToIndex({ index, animated: false, viewPosition: 0, viewOffset: target.offsetTop });
    const step = () => {
      frame = undefined;
      const index = store.indexOfAnchor(target);
      if (finished || !list || index < 0) {
        own.cancel();
        return;
      }
      void list.measureScrollPosition().then((position) => {
        if (finished) return;
        frames += 1;
        const aligned = position !== null && position.index === index && Math.abs(-position.offset - target.offsetTop) <= ALIGNED_WITHIN;
        stable = aligned ? stable + 1 : 0;
        if (!aligned) align(index);
        if (stable >= ANCHOR_HOLD_STABLE_FRAMES || frames >= ANCHOR_HOLD_MAX_FRAMES) {
          own.cancel();
          track();
          return;
        }
        frame = requestAnimationFrame(step);
      });
    };
    const index = store.indexOfAnchor(target);
    if (index < 0) {
      own.cancel();
      return;
    }
    align(index);
    track();
    frame = requestAnimationFrame(step);
  };
  const holdMatch = (target: RowAnchor, match: PartMatch) => {
    stopHold();
    follow.release();
    const alignRow = () => {
      const index = store.indexOfAnchor(target);
      if (index < 0) return false;
      list?.scrollToIndex({ index, animated: false, viewPosition: 0, viewOffset: target.offsetTop });
      return true;
    };
    let own: { cancel: () => void } | null = null;
    own = holdMatchInMiddle({
      match,
      list: () => list,
      floor: () => props.floor?.(),
      alignRow,
      measureMatch: store.search.measureMatch,
      onEnd: () => {
        if (own && hold === own) hold = null;
        track();
      },
    });
    const started = own;
    hold = started;
    return () => started.cancel();
  };
  let noteReveal = 0;
  cleanup(() => { noteReveal += 1; });
  const revealPageNote = async (key: string, page: ViewRef) => {
    const viewport = list;
    const session = store.session()?.id;
    if (!viewport || !session) return;
    const wasAtEnd = follow.atEnd();
    const ticket = ++noteReveal;
    stopHold();
    const [pageBox, listBox, floorBox] = await Promise.all([
      page.measure(), viewport.measure(), props.floor?.()?.measure(),
    ]);
    if (!pageBox || !listBox || ticket !== noteReveal || session !== store.session()?.id) return;
    const bottom = listBox.pagePosition.y + listBox.bounds.size.height;
    const visibleBottom = Math.min(bottom, floorBox?.pagePosition.y ?? bottom) - PAGE_NOTE_GAP;
    if (pageBox.pagePosition.y + pageBox.bounds.size.height <= visibleBottom) return;
    const index = store.indexOfRowKey({ rowKey: key });
    if (index === undefined) return;
    if (wasAtEnd) {
      follow.toEnd();
      return;
    }
    follow.release();
    viewport.scrollToIndex({ index, viewPosition: 1, viewOffset: visibleBottom - bottom, animated: false });
  };
  const alignBlock = async (block: ViewRef) => {
    const ticket = ++noteReveal;
    for (let frames = 0; frames < BLOCK_REVEAL_FRAMES; frames += 1) {
      await new Promise(requestAnimationFrame);
      if (ticket !== noteReveal) return;
      const [box, end] = await Promise.all([block.measure(), readEnd(null)]);
      const view = await list?.measure();
      if (ticket !== noteReveal || !box || !end || !view) return;
      const above = view.pagePosition.y + BLOCK_TOP_GAP - box.pagePosition.y;
      if (above <= 1) continue;
      follow.release();
      list?.scrollToOffset({ offset: Math.max(0, end.scroll - above), animated: false });
    }
  };
  const takeViewport = () => {
    stopHold();
    noteReveal += 1;
  };
  const userScroll = () => {
    takeViewport();
    props.onUserScroll?.();
  };
  const hoverPause = createHoverPause();
  const wheel = (event: WheelEvent) => {
    hoverPause.wheel(event);
    userScroll();
    follow.wheel(event.delta.y);
  };
  const drag = () => {
    userScroll();
    follow.release();
  };
  const view: TranscriptView = {
    endPosition: () => {
      if (!list) return Promise.resolve(null);
      follow.toEnd();
      return list.measureScrollPosition();
    },
    scrollToRow: (index, viewOffset) => {
      follow.release();
      list?.scrollToIndex({ index, animated: false, viewPosition: 0, viewOffset });
      track();
    },
    holdAnchor,
    holdMatch,
    anchor: () => anchor,
    atEnd: follow.atEnd,
    toEnd: () => {
      takeViewport();
      follow.toEnd();
    },
    showBlock: (block) => {
      takeViewport();
      follow.toEnd();
      void alignBlock(block).catch(() => undefined);
    },
    sent: () => {
      takeViewport();
      follow.sent();
    },
    resetPosition: () => {
      takeViewport();
      nearStart.set(true);
      measuring += 1;
      anchor = null;
      follow.reset(true);
    },
  };

  let scrolled = false;
  const reportScrolled = (event: ScrollEvent) => {
    const next = event.offset.y > SCROLLED_OFF_TOP;
    if (next === scrolled) return;
    scrolled = next;
    props.onScrolledChange?.(next);
  };

  const flags = Perf.flags();
  let travelled = 0;
  let last: number | null = null;
  let logged = 0;
  const logScroll = flags.scrollLog
    ? (event: ScrollEvent) => {
        const y = event.offset.y;
        if (last !== null) travelled += Math.abs(y - last);
        last = y;
        const now = Date.now();
        if (now - logged >= 250) {
          logged = now;
          Perf.log(`scroll ${Math.round(travelled)} ${Math.round(y)}`);
        }
      }
    : undefined;
  const onScroll = (event: ScrollEvent) => {
    hoverPause.scrolled();
    if (store.rows().length > 0) follow.scrolled({ offset: event.offset.y, content: event.contentSize.height, viewport: event.size.height });
    reportScrolled(event);
    selection?.scrolled();
    if (history) nearStart.set(event.offset.y < event.size.height * HISTORY_REACH_VIEWPORTS);
    reportGeometry();
    if (props.onView && store.rows().length > 0) track();
    logScroll?.(event);
  };

  const gutterClass = () => (props.gutterPx ? "" : props.gutter ?? "px-6");
  const gutterStyle = () => {
    if (!props.gutterPx) return undefined;
    const width = viewportWidth();
    const usual = props.gutterPx(width || Infinity);
    if (!props.selecting?.() || width === 0) return { paddingHorizontal: usual };
    const outside = Math.max(0, (width - chatColumnWidth()) / 2);
    const start = Math.max(usual, Math.min(SELECTION_GUTTER, SELECTION_GUTTER + chatColumnWidth() / 2 - width / 2));
    return { paddingStart: outside + start, paddingEnd: outside + usual };
  };
  const rowWidth = () => ({
    maxWidth: props.gutterPx && props.gutterInsideColumn ? chatColumnWidth() - props.gutterPx(viewportWidth() || Infinity) * 2 : messageColumnWidth(),
  });
  const leftOut = (row: Row) => props.selecting?.() === true && !(row.kind === "user" ? !row.blank : row.kind === "text" && row.depth === 0 && !row.turnId.startsWith("head:"));
  const linkChipsOf = createPromptLinkChips(linkDirectory, filePreview.open);
  const promptText = ({ messageId, partIds }: { messageId: string; partIds: readonly string[] }) =>
    partIds.flatMap((partId) => pendingPromptText(partId) ?? []).join("\n") || (store.promptTexts().get(messageId) ?? "");
  const gapBelow = (row: Row) => (row.gapBelow && !props.peek ? "pb-2" : "");
  const drawRow = (row: () => Row) => drawByKind(row, (as) =>
    as(asUser, (r) => (
      <UserRow
            row={r}
            onOpenFile={filePreview.open}
            contexts={() => props.contextsOf?.(r().messageId) ?? NO_CONTEXTS}
            linkChips={() => linkChipsOf(props.contextsOf?.(r().messageId) ?? NO_CONTEXTS, () => promptText(r()), () => r().files)}
            search={store.search}
            onExpand={follow.expand}
            selection={props.selectionOf ? () => props.selectionOf?.({ kind: "prompt", messageId: r().messageId }) ?? null : undefined}
            actions={props.peek ? <View class="h-3" /> : props.renderActions?.(r, () => hovered()?.key === r().key)}
          />
    ))
    ?? as(asOrigin, (r) => (
      <OriginRow
            row={r}
            text={() => [...(props.contextsOf?.(r().messageId) ?? NO_CONTEXTS).map(({ part }) => part.text), promptText(r())].filter(Boolean).join("\n")}
            openSession={openNoticeSession}
            onExpand={follow.expand}
          />
    ))
    ?? as(asFold, (r) => (
      <FoldRow row={r} onToggle={() => toggleFold(r())} />
    ))
    ?? as(asGroup, (r) => (
      <GroupRow row={r} onToggle={() => toggleFold(r())} onMore={() => toggle({ ...r(), open: r().more?.open === true }, () => store.toggleGroupMore(r()))} />
    ))
    ?? as(asTool, (r) => (
      <OpenSession.Provider value={(sessionId, directory) => { store.keepOpen(r()); openRowSession(sessionId, directory); }}>
        <ToolRow row={r} filePanelDirectory={props.filePanelDirectory} directory={() => store.session()?.directory ?? ""}
          sessionID={() => store.session()?.id ?? ""} siblingCalls={() => store.siblingCalls(r().partId)} working={store.running}
          onToggle={() => toggle(r(), () => store.toggle(r()))} onInspect={() => store.keepOpen(r())} />
      </OpenSession.Provider>
    ))
    ?? as(asReasoning, (r) => (
      <ReasoningRow row={r} onToggle={() => toggle(r(), () => store.toggle(r()))} />
    ))
    ?? as(asText, (r) => (
      <TextRow row={r} place={placeOf} phone={props.phone} peek={props.peek} tableExpansion={props.expandTables ? tableExpansion : undefined} search={store.search} onSelect={selection ? undefined : store.select} selected={selection} uiBlocks={uiBlocks}
        selection={props.selectionOf ? () => (r().depth === 0 ? props.selectionOf?.({ kind: "answer", turnId: r().turnId }) ?? null : null) : undefined} />
    ))
    ?? as(asNotice, (r) => (
      <NoticeRow row={r} openSession={openNoticeSession} sessionID={() => store.session()?.id ?? ""}
        directory={() => store.session()?.directory ?? ""} filePanelDirectory={props.filePanelDirectory} rewind={props.runRewind} />
    ))
    ?? as(asPage, (r) => (
      <Each
          of={[{ key: JSON.stringify([pageRuntimeGeneration(), store.session()?.id, r().key]), row: r() }]}
          key={(page) => page.key}
        >
          {(page) => (
            <PageRow
              row={() => page().row}
              sessionId={() => store.session()?.id ?? ""}
              directory={() => store.session()?.directory || null}
              revealNote={(view) => { void revealPageNote(page().row.key, view); }}
            />
          )}
        </Each>
    ))
    ?? as(asFooter, (r) => (
      <FooterRow row={r} errorOnly={props.peek} directory={() => props.filePanelDirectory?.() || store.session()?.directory || ""}
        turn={() => ({ sessionId: store.session()?.id ?? null, turnId: store.rows().at(-1)?.turnId === r().turnId ? undefined : r().turnId })}
        actions={props.renderActions?.(r, () => hovered()?.kind === "answer" && hovered()?.turn === r().turnId)} />
    )));

  // The opaque background lets Chromium scroll the list on the compositor
  // at 1x and keep LCD text (patches/nsh/web-compositor-scroll.md).
  return (
    <>
    {selection && guests ? (
      <TextSelectionMenu
        {...liveSelectionMenuProps(() => store.session()?.id ?? null, () => store.session()?.directory || null)}
        selectionActions={guests.actions()}
        runSelectionAction={guests.run}
        containerRef={viewport}
        readingKey={selection.answer() ?? ""}
        textSelection={selection.driver}
      />
    ) : null}
    <View ref={selection?.within} class="min-h-0 flex-1" selectable={selection !== undefined} onSelectionChange={selection?.observe}
      onTouchStartCapture={hoverPause.press} onTouchEndCapture={hoverPause.release} onTouchCancelCapture={hoverPause.release} onMouseMove={hoverPause.moved()}>
    <List
      keptIndices={selection?.held()}
      onLayout={({ bounds }) => {
        if (props.expandTables || props.selecting) viewportWidth.set(bounds.size.width);
        viewportHeight = bounds.size.height;
        follow.grew();
        reportGeometry();
      }}
      ref={(node: ListRef) => {
        list = node;
        viewport.set(node);
        props.onView?.(view);
      }}
      each={store.list()}
      keyExtractor={(row: Row) => row.key}
      stickyHeaderIndices={stickyPrompts() ? store.sticky() : []}
      estimatedItemSize={96}
      initialScrollAtEnd={initialScrollAtEnd}
      maintainVisibleContentPosition={{ autoscrollToBottomThreshold: keepsEnd() ? FOLLOW_ANY_DISTANCE : undefined }}
      onScroll={onScroll}
      onLoadMoreAtStart={history ? () => nearStart.set(true) : undefined}
      loadMoreAtStartThreshold={HISTORY_REACH_VIEWPORTS}
      onWheel={wheel}
      onScrollDragStart={drag}
      scrollEventThrottle={100}
      testID={props.testID ?? "transcript"}
      header={() => (
        <View ref={(node: ViewRef) => { contentStart = node; }} style={hoverPause.contentStyle()}>
          {history ? (
            <ChatHistoryHeader
              buttonTestID={history.testID}
              shown={nearStart() && history.hasOlder()}
              loading={history.loading()}
              onLoadOlder={() => {
                takeViewport();
                history.loadOlder();
              }}
            />
          ) : null}
        </View>
      )}
      footer={() => (
        <View
          onLayout={({ bounds }) => {
            if (bounds.size.height !== footerHeight) follow.remeasure();
            footerHeight = bounds.size.height;
            reportGeometry();
          }}
          style={hoverPause.contentStyle()}
        >
          <View ref={(node: ViewRef) => { rowsEnd = node; }} />
          {props.footer?.()}
          <View ref={(node: ViewRef) => { contentEnd = node; }} />
        </View>
      )}
      class={props.peek ? "flex-1" : "flex-1 bg-background"}
      contentStyle={{ paddingTop: startPadding(), paddingBottom: endPadding() }}
    >
      {(row: () => Row) => {
        let height = 0;
        let cellHeight = -1;
        let cellKey = "";
        const withheld = () => motions.withheld(row().key);
        effect(() => {
          const { key } = row();
          if (height > 0) untracked(() => motions.assumed(key, height));
        });
        const prompt = computed(() => {
          const current = row();
          if (current.kind !== "user") return null;
          const cards = props.contextsOf?.(current.messageId) ?? NO_CONTEXTS;
          return { row: current, parts: JSON.stringify([current.partIds, current.files.map((file) => file.id), cards.map(({ part }) => part.id)]) };
        });
        let shownPrompt: ReturnType<typeof prompt> = null;
        effect(() => {
          const before = shownPrompt;
          const now = prompt();
          shownPrompt = now;
          if (before && now && before.row.key === now.row.key && before.parts !== now.parts) untracked(() => motions.regrow(now.row));
        });
        const enter = () => {
          const current = row();
          if (current.kind === "user" || current.kind === "footer" || current.kind === "page" || (current.kind === "text" && current.depth === 0)) {
            hovered.set({ key: current.key, turn: current.turnId, kind: current.kind === "user" ? "user" : "answer" });
          }
        };
        const leave = () => {
          if (hovered()?.key === row().key) hovered.set(null);
        };
        const cellLook = givenProps({
          testID: () => `transcript-row-${row().key}`,
          class: () => `w-full shrink-0 ${gapBelow(row())}`,
          onMouseEnter: () => (props.renderActions ? enter : undefined),
          onMouseLeave: () => (props.renderActions ? leave : undefined),
        });
        return (
          <View
            class={`w-full ${props.rowClass ?? (props.selecting?.() ? "" : "bg-background")}`}
            style={hoverPause.contentStyle()}
            onLayout={({ bounds }) => {
              const { key } = row();
              const sameRow = key === cellKey;
              cellKey = key;
              if (bounds.size.height === cellHeight) {
                if (!sameRow) follow.remeasure();
                return;
              }
              const by = cellHeight < 0 ? 0 : bounds.size.height - cellHeight;
              cellHeight = bounds.size.height;
              follow.grew(by, sameRow && by !== 0);
              reportGeometry();
            }}
          >
            <View class={`w-full items-center ${gutterClass()}`} style={[gutterStyle(), motions.styleOf(row().key)]}>
              <View
                {...cellLook}
                style={leftOut(row()) ? { ...rowWidth(), opacity: 0.4, pointerEvents: "none" } : rowWidth()}
                ref={(node: ViewRef) => {
                  const cell = { view: node, row };
                  cells.add(cell);
                  cleanup(() => cells.delete(cell));
                }}
                onLayout={({ bounds }) => {
                  if (!untracked(withheld)) {
                    height = bounds.size.height;
                    motions.measured(untracked(row).key, height);
                  }
                }}
              >
                <If when={!withheld()}>{drawRow(row)}</If>
              </View>
            </View>
            <Each of={motions.closingAfter(row().key)} key={(box) => box.key}>
              {(box) => (
                <View class={`w-full items-center ${gutterClass()}`} style={[gutterStyle(), { pointerEvents: "none" }, box().style()]} accessibilityElementsHidden>
                  <Each of={box().rows} key={(left) => left.key}>
                    {(left) => <View class={`w-full shrink-0 ${gapBelow(left())}`} style={rowWidth()}>{drawRow(left)}</View>}
                  </Each>
                </View>
              )}
            </Each>
          </View>
        );
      }}
    </List>
    </View>
    {filePreview.view()}
    </>
  );
}
