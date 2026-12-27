import type { GuestActionItem } from "@openchamber/sdk";
import { computed, signal, untracked } from "nsh";
import type { ListProps, ViewRef } from "nsh";

import { focusChatInput } from "@/components/chat/composer/editor/dom";
import { useGuestActions } from "@/hooks/useGuestSurfaces";
import { guestActionsWhere, type GuestActionEntry } from "@/lib/guests/actions";
import { runGuestAction } from "@/lib/guests/run-action";
import { useI18n } from "@/lib/i18n";
import { createChatDraftIdentity } from "@/lib/chatDraftPersistence";
import { resolveProjectForSessionDirectory } from "@/lib/projectResolution";
import { summarizeSelectionForNotes } from "@/lib/smallModel";
import { useInlineCommentDraftStore } from "@/stores/useInlineCommentDraftStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useInputStore } from "@/sync/input-store";
import { useSessionUIStore } from "@/sync/session-ui-store";

import type { CopiedPlace, TranscriptQuotes } from "../stores/transcript-quotes";
import { registerActiveSelectionToolbar } from "../app/chat/selection-toolbar";
import { useHook } from "../state/hooks/use-hook";
import { getRuntimeKey } from "../state/runtime-switch";
import type { NativeTextSelection, TextSelectionEvent, TextSelectionMenuProps, TextSelectionRect } from "../ui/text-selection-menu";
import { useProjectContextStore } from "./project-context";
import type { Row } from "./rows";

/** Copied from React's `components/chat/message/selectionMarkdown` (which reads the DOM): the selection as a fenced Markdown block. */
export const wrapMarkdownSelectionForChat = (markdown: string): string => {
  const longestBacktickRun = Math.max(0, ...Array.from(markdown.matchAll(/`+/g), (match) => match[0].length));
  const fence = "`".repeat(Math.max(3, longestBacktickRun + 1));
  return `${fence}md\n${markdown}\n${fence}`;
};

/**
 * A text part's selection as `TextSelectionMenu` reads one: `PartText` reports each settled
 * selection with its box in the window, which `report` hands on. The text is what a copy gives
 * (NSH's text view), where React serializes the DOM range back to Markdown.
 */
export function createPartSelection(messageId: () => string | null) {
  let listener: ((event: TextSelectionEvent) => void) | null = null;
  let current: { text: string; rect: TextSelectionRect } | null = null;
  let heldRect: TextSelectionRect | null = null;
  let lastRect: TextSelectionRect | null = null;
  const driver: NativeTextSelection = {
    observe: (_container, _options, next) => {
      listener = next;
      return () => {
        if (listener === next) listener = null;
      };
    },
    measure: () => heldRect ?? current?.rect ?? null,
    hasSelection: () => current !== null,
    // The text view's own highlight goes too, as React's removeAllRanges(); the view then
    // reports an empty selection, which the menu reads as nothing selected.
    clear: (container) => {
      current = null;
      container.clearSelection();
    },
    hold: () => {
      heldRect = current?.rect ?? lastRect;
    },
    release: () => {
      heldRect = null;
    },
  };
  const report = (text: string, rect: TextSelectionRect) => {
    current = text ? { text, rect } : null;
    if (current) lastRect = rect;
    listener?.({ type: "selection", text, markdownText: text, rect, messageId: messageId() });
  };
  const moveTo = (rect: TextSelectionRect) => {
    if (heldRect) heldRect = rect;
    else if (current) current = { ...current, rect };
    else return;
    lastRect = rect;
    listener?.({ type: "moved" });
  };
  return { driver, report, moveTo, rect: () => heldRect ?? current?.rect ?? null };
}

type SelectionChange = Parameters<NonNullable<ListProps<Row>["onSelectionChange"]>>[0];
type SelectedTranscript = {
  rows: () => readonly Row[];
  indexOfRowKey: (anchor: { rowKey: string }) => number | undefined;
  messageOfRow: (row: Row) => string | undefined;
  select: (text: string) => void;
  quotes: Pick<TranscriptQuotes, "capture">;
};

type Ends = { anchor: string; focus: string };
const NO_ROWS: number[] = [];
const NO_RECT: TextSelectionRect = { left: 0, top: 0, width: 0, height: 0 };

export function createTranscriptSelection(store: SelectedTranscript) {
  const ends = signal<Ends | null>(null);
  const commented = signal<Ends | null>(null);
  const answer = signal<string | null>(null);
  const menu = createPartSelection(() => untracked(answer));
  const held = computed(() => {
    const rows = [ends(), commented()].flatMap((selected) => {
      if (!selected) return NO_ROWS;
      const first = store.indexOfRowKey({ rowKey: selected.anchor });
      const last = store.indexOfRowKey({ rowKey: selected.focus });
      if (first === undefined || last === undefined) return NO_ROWS;
      const from = Math.min(first, last);
      return Array.from({ length: Math.abs(last - first) + 1 }, (_row, at) => from + at);
    });
    return rows.length === 0 ? NO_ROWS : [...new Set(rows)].sort((a, b) => a - b);
  });
  const answerOf = (selected: Ends): string | null => {
    const messages = [selected.anchor, selected.focus].map((rowKey) => {
      const row = store.rows()[store.indexOfRowKey({ rowKey }) ?? -1];
      return row?.kind === "text" ? store.messageOfRow(row) : undefined;
    });
    return messages[0] !== undefined && messages[0] === messages[1] ? messages[0] : null;
  };
  const anchorKey = computed(() => commented()?.anchor ?? (answer() === null ? null : ends()?.anchor ?? null));
  let anchorRow: { key: string; view: ViewRef } | null = null;
  let reported: TextSelectionRect | null = null;
  let placed: { view: ViewRef; rect: TextSelectionRect; y: number } | null = null;
  let reading = 0;
  let last: { ends: Ends; answer: string | null; rect: TextSelectionRect | null } | null = null;
  let area: ViewRef | null = null;
  let settled: { messageId: string; text: string; from: CopiedPlace; to: CopiedPlace } | null = null;
  const partAt = (rowKey: string): string => {
    const row = store.rows()[store.indexOfRowKey({ rowKey }) ?? -1];
    return row?.kind === "text" ? row.partId : "";
  };
  let edges: { top: number; bottom: number } | null = null;
  const readAnchor = (view: ViewRef, then: (y: number) => void) => {
    const ticket = ++reading;
    void Promise.all([view.measure(), area?.measure()]).then(([box, around]) => {
      if (ticket !== reading) return;
      edges = around ? { top: around.pagePosition.y, bottom: around.pagePosition.y + around.bounds.size.height } : null;
      if (box) then(box.pagePosition.y);
    });
  };
  const place = () => {
    const rect = reported;
    const row = anchorRow;
    if (!rect || !row || row.key !== untracked(anchorKey)) return;
    readAnchor(row.view, (y) => {
      placed = { view: row.view, rect, y };
      menu.moveTo(rect);
    });
  };
  const followAnchor = (key: string, view: ViewRef) => {
    anchorRow = { key, view };
    place();
  };
  const scrolled = () => {
    const from = placed;
    if (!from) return;
    readAnchor(from.view, (y) => menu.moveTo({ ...from.rect, top: from.rect.top + y - from.y }));
  };
  const dropAnchor = () => {
    reading += 1;
    placed = null;
    reported = null;
    commented.set(null);
    answer.set(null);
  };
  const forget = () => {
    const selected = untracked(ends);
    if (selected) last = { ends: selected, answer: untracked(answer), rect: menu.rect() };
    dropAnchor();
    ends.set(null);
    store.select("");
    menu.report("", NO_RECT);
  };
  const observe = ({ text, anchor, focus, dragging, pageBounds }: SelectionChange) => {
    const commenting = untracked(commented) !== null;
    if (!text) {
      if (dragging) return;
      if (commenting) {
        ends.set(null);
        store.select("");
      } else forget();
      return;
    }
    const previous = untracked(ends);
    const start = anchor?.key ?? previous?.anchor ?? focus?.key;
    const end = focus?.key ?? previous?.focus ?? start;
    if (start === undefined || end === undefined) return;
    if (previous?.anchor !== start || previous.focus !== end) ends.set({ anchor: start, focus: end });
    if (dragging || !pageBounds) return;
    store.select(text);
    if (commenting) return;
    const owner = untracked(() => answerOf({ anchor: start, focus: end }));
    answer.set(owner);
    settled = owner === null ? null : untracked(() => ({
      messageId: owner,
      text,
      from: { partId: partAt(start), offset: anchor?.offset ?? 0 },
      to: { partId: partAt(end), offset: focus?.offset ?? 0 },
    }));
    const { origin, size } = pageBounds;
    const rect = owner === null ? NO_RECT : { left: origin.x, top: origin.y, width: size.width, height: size.height };
    menu.report(owner === null ? "" : text, rect);
    placed = null;
    reported = owner === null ? null : rect;
    place();
  };
  const driver: NativeTextSelection = {
    ...menu.driver,
    boundary: () => edges,
    captureAnchor: () => settled && store.quotes.capture(settled.messageId, settled.text, settled.from, settled.to),
    hold: () => {
      menu.driver.hold?.();
      const selected = untracked(ends);
      if (!selected && last) {
        answer.set(last.answer);
        reported = last.rect;
      }
      commented.set(selected ?? last?.ends ?? null);
      if (!placed) place();
    },
    release: () => {
      menu.driver.release?.();
      if (untracked(commented)) dropAnchor();
    },
  };
  const within = (view: ViewRef) => {
    area = view;
  };
  return { driver, answer, held, observe, forget, anchorKey, followAnchor, scrolled, within };
}

export type TranscriptSelection = ReturnType<typeof createTranscriptSelection>;

/**
 * What React's TextSelectionMenu reads from its stores, for the live transcript: Comment adds a
 * chat quote to the composer on screen (its address in the input store, the btw composer's while
 * that shows), Add to chat appends the quote to it, Ask opens the btw composer with it.
 */
export function liveSelectionMenuProps(
  sessionId: () => string | null,
  directory: () => string | null,
): Omit<TextSelectionMenuProps, "containerRef" | "readingKey" | "textSelection"> {
  return {
    canReadAloud: false,
    get currentSessionId() {
      return sessionId();
    },
    get selectionDirectory() {
      return directory() ?? "";
    },
    // React's currentProjectRef: the project (or the project of the worktree) the session runs in.
    get currentProjectRef() {
      const resolved = resolveProjectForSessionDirectory(
        useProjectsStore.getState().projects,
        useSessionUIStore.getState().availableWorktreesByProject,
        directory(),
      );
      return resolved ? { id: resolved.id, path: resolved.path } : null;
    },
    summarizeSelectionForNotes: (text, session) => summarizeSelectionForNotes(text, session),
    createNote: async (project, note) => Boolean(await useProjectContextStore.getState().createNote(project, note)),
    focusColumnInput: focusChatInput,
    setPendingInputText: (text, mode, target) => useInputStore.getState().setPendingInputText(text, mode, target),
    requestBtwComposer: (request) => useInputStore.getState().requestBtwComposer(request),
    addDraft: (target, draft) => useInlineCommentDraftStore.getState().addDraft(target, draft),
    mobileCommentController: {
      getScope: () => {
        const inline = useInputStore.getState().composerAddress?.inline ?? null;
        return inline ? { runtimeKey: getRuntimeKey(), directory: inline.directory, sessionKey: inline.sessionKey } : null;
      },
      open: () => false,
    },
    registerActiveSelectionToolbar,
    wrapMarkdownSelectionForChat,
    createChatDraftIdentity,
  };
}

export type GuestSelectionActions = {
  actions: () => readonly GuestActionEntry[];
  run: (entry: GuestActionEntry, item: GuestActionItem) => void;
};

/**
 * React's selection actions of installed guests (`guestActionsWhere(useGuestActions(), "selection")`)
 * and their run (`runGuestAction`), read once per transcript: the menu names the session, message
 * and quote of each run itself.
 */
export function useGuestSelectionActions(): GuestSelectionActions {
  const guests = useHook(() => {
    const { t } = useI18n();
    return { actions: guestActionsWhere(useGuestActions(), "selection"), t };
  });
  return {
    actions: () => guests().actions,
    run: (entry, item) => void runGuestAction(entry, item, guests().t),
  };
}
