import { cleanup, computed, effect, signal, untracked, type ListRef, type ScrollEvent, type ViewRef, type WheelEvent } from "nsh";
import { Perf } from "openchamber-native";

import { openSessionLink } from "@/lib/router/openSessionFromRoute";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { touchType } from "../host/touch-type";
import { memo, select } from "../state/bind";
import { chatStill, comingChatWidth } from "../ui/motion/chat-width";
import { subscribeRuntimeEndpointChanged } from "../state/runtime-switch";
import type { PartMatch } from "../stores/transcript-search";
import { isNearEnd, readActiveTurn, type ScrollPlace } from "./active-turn";
import { browserFrame, createEndFollow, type EndGeometry } from "./follow-end";
import { createHoverPause } from "./hover-pause";
import { createTranscriptSelection, useGuestSelectionActions } from "./live-selection";
import type { LiveUiBlocks } from "./live-ui-block";
import { holdMatchInMiddle } from "./match-hold";
import { ANCHOR_HOLD_MAX_FRAMES, ANCHOR_HOLD_STABLE_FRAMES, type RowAnchor } from "./open-position";
import type { TranscriptTableExpansion } from "./part-text";
import { pendingPromptText } from "./pending-prompts";
import { createPromptFilePreview } from "./prompt-file-preview";
import { createPromptLinkChips } from "./prompt-link-chips";
import { createReplyLinks } from "./reply-links";
import { createRowMotions } from "./row-motion";
import type { Row } from "./rows";
import {
  ALIGNED_WITHIN,
  ANSWER_TOP,
  BLOCK_REVEAL_FRAMES,
  BLOCK_TOP_GAP,
  HISTORY_REACH_VIEWPORTS,
  NO_EXPANDED_TABLES,
  PAGE_NOTE_GAP,
  SCROLLED_OFF_TOP,
  selectionGutter,
  TAIL_RESERVE,
  type TranscriptProps,
  type TranscriptView,
} from "./transcript-view-model";
import { createUiBlockAnswers } from "./ui-block-answers";
import { chatColumnWidth, columnMaxWidth } from "../ui/chat-column-width";
import { rem } from "../ui/root-size";

export function createTranscriptScroll(props: TranscriptProps) {
  const viewportWidth = signal(0);
  const expandedTables = signal(new Map<string, string[]>());
  let tableViewport = 0;
  const settledViewport = memo(() => {
    const width = comingChatWidth(viewportWidth());
    if (chatStill() || width < tableViewport) tableViewport = width;
    return tableViewport;
  });
  const tableExpansion: TranscriptTableExpansion = {
    width: () => {
      const width = settledViewport();
      return Math.max(0, width - (props.gutterPx?.(width) ?? 24) * 2 - 2);
    },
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
  const sessionDirectory = () => props.sessionDirectory?.() || store.session()?.directory || "";
  const linkDirectory = () => props.filePanelDirectory?.() || sessionDirectory();
  const filePreview = createPromptFilePreview(linkDirectory);
  const replyLinks = createReplyLinks(linkDirectory, () => store.session()?.id ?? null);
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
  const uiBlockDirectory = () => sessionDirectory() || null;
  const uiBlocks: LiveUiBlocks = {
    sessionId: uiBlockSession,
    directory: uiBlockDirectory,
    messageOf: store.ownerOfPart,
    revision: store.revision,
    answers: createUiBlockAnswers({
      sessionId: uiBlockSession, revert: store.revert, notices: store.notices, historyRead: () => props.historyRead?.() ?? true,
    }),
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
  const layout = () => `${touchType()} ${chatColumnWidth()}`;
  let laidOut = untracked(layout);
  effect(() => {
    const next = layout();
    if (next === laidOut) return;
    laidOut = next;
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
  let place: ScrollPlace | null = null;
  let measuring = 0;
  // A list emptied while the session switches has no reading position: the last one stands.
  const track = () => {
    if (store.rows().length === 0 || untracked(hidden)) return;
    const ticket = ++measuring;
    const current = () => ticket === measuring && store.rows().length > 0 && !untracked(hidden);
    void list?.measureScrollPosition().then((position) => {
      if (!current()) return;
      anchor = position ? store.anchorAt(position.index, -position.offset) : null;
      if (!position || !list) {
        props.onActiveTurn?.(null);
        return;
      }
      void readActiveTurn({
        rows: untracked(store.rows), top: position.index, list, nearEnd: follow.atEnd() || (place !== null && isNearEnd(place)),
        viewOf: (key) => [...cells].find((cell) => untracked(cell.row).key === key)?.view,
      }).then((turnId) => {
        if (current()) props.onActiveTurn?.(turnId);
      }, () => undefined);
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
    endPosition: (replyIsNew = false) => {
      if (!list) return Promise.resolve(null);
      follow.enter(replyIsNew);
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

  const revealedCards = new Set<string>();
  const revealWaitingCard = (block: ViewRef, partId: string) => {
    if (revealedCards.has(partId)) return;
    revealedCards.add(partId);
    if (follow.atEnd()) view.showBlock(block);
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
    place = { offset: event.offset.y, content: event.contentSize.height, viewport: event.size.height };
    if (store.rows().length > 0) follow.scrolled(place);
    reportScrolled(event);
    selection?.scrolled();
    if (history) nearStart.set(event.offset.y < event.size.height * HISTORY_REACH_VIEWPORTS);
    reportGeometry();
    if (props.onView && store.rows().length > 0) track();
    logScroll?.(event);
  };

  const gutterClass = () => (props.gutterPx ? "" : props.gutter ?? "px-6");
  const columnGutter = memo(() => props.gutterPx?.(comingChatWidth(viewportWidth()) || Infinity) ?? null);
  const gutterStyle = () => {
    const usual = columnGutter();
    if (usual === null) return undefined;
    const width = props.selecting?.() ? viewportWidth() : 0;
    if (width === 0) return { paddingHorizontal: usual };
    const outside = Math.max(0, (width - chatColumnWidth()) / 2);
    const start = Math.max(usual, Math.min(selectionGutter(), selectionGutter() + chatColumnWidth() / 2 - width / 2));
    return { paddingStart: outside + start, paddingEnd: outside + usual };
  };
  const rowWidth = () => {
    const inset = columnGutter();
    return { maxWidth: columnMaxWidth(chatColumnWidth() - (inset !== null && props.gutterInsideColumn ? inset * 2 : rem(3))) };
  };
  const leftOut = (row: Row) => props.selecting?.() === true && !(row.kind === "user" ? !row.blank : row.kind === "text" && row.depth === 0 && !row.turnId.startsWith("head:"));
  const linkChipsOf = createPromptLinkChips(linkDirectory, filePreview.open);
  const promptText = ({ messageId, partIds }: { messageId: string; partIds: readonly string[] }) =>
    partIds.flatMap((partId) => pendingPromptText(partId) ?? []).join("\n") || (store.promptTexts().get(messageId) ?? "");
  const gapBelow = (row: Row) => (row.gapBelow && !props.peek ? "pb-2" : "");

  return {
    filePreview, replyLinks, linkChipsOf, promptText, store, follow, hovered, openNoticeSession, toggleFold, toggle, openRowSession, placeOf,
    tableExpansion, selection, sessionDirectory, uiBlocks, pageRuntimeGeneration, revealPageNote, revealWaitingCard, guests, viewport, hoverPause, viewportWidth,
    reportGeometry, view, stickyPrompts, initialScrollAtEnd, keepsEnd, onScroll, history, nearStart, wheel, drag, takeViewport,
    startPadding, endPadding, motions, gapBelow, gutterClass, gutterStyle, leftOut, rowWidth, cells,
    get viewportHeight() { return viewportHeight; },
    set viewportHeight(value: typeof viewportHeight) { viewportHeight = value; },
    get list() { return list; },
    set list(value: typeof list) { list = value; },
    get contentStart() { return contentStart; },
    set contentStart(value: typeof contentStart) { contentStart = value; },
    get footerHeight() { return footerHeight; },
    set footerHeight(value: typeof footerHeight) { footerHeight = value; },
    get rowsEnd() { return rowsEnd; },
    set rowsEnd(value: typeof rowsEnd) { rowsEnd = value; },
    get contentEnd() { return contentEnd; },
    set contentEnd(value: typeof contentEnd) { contentEnd = value; },
  };
}

export type TranscriptScroll = ReturnType<typeof createTranscriptScroll>;
