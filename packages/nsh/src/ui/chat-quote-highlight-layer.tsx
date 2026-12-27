import { cleanup, computed, effect, Overlay, signal, untracked } from "nsh";
import type { Bounds, Point } from "nsh";

import type { ChatQuoteHighlightStore, ChatQuoteMark } from "@/components/chat/hooks/chatQuoteHighlightStore";
import type { ChatQuoteAnchor } from "@/lib/chatQuoteAnchor";

import { ChatQuoteMarkPopover } from "./chat-quote-mark-popover";

export type QuoteResolution =
  | { kind: "waiting" | "missing" }
  | { kind: "next-slice"; advance: () => void }
  | { kind: "found"; reveal: () => void };

type MarkState = Pick<ChatQuoteMark, "id" | "messageId" | "anchor"> & { focused: boolean };

export type ChatQuoteHighlightSurface = {
  syncMarks: (marks: readonly MarkState[]) => void;
  resolveQuote: (messageId: string, anchor: ChatQuoteAnchor) => QuoteResolution;
  flashQuote: (quote: { messageId: string; anchor: ChatQuoteAnchor } | null) => void;
  subscribeQuote: (messageId: string, anchor: ChatQuoteAnchor, onChange: () => void) => () => void;
  subscribeNavigationIntent: (onIntent: () => void) => () => void;
  subscribeMarksPointer: (handlers: {
    hover: (markId: string, anchor: Bounds) => void;
    leave: () => void;
    press: (markId: string, anchor: Bounds) => void;
    move: (markId: string, anchor: Bounds | null) => void;
  }) => () => void;
  markAt: (point: Point) => Promise<string | null>;
};

type Props = {
  store: ChatQuoteHighlightStore;
  scrollNode: ChatQuoteHighlightSurface | null;
  sessionKey?: string;
  testID?: string;
  loadHistoryUntilMessage: (messageId: string) => Promise<boolean>;
  scrollToMessage: (messageId: string, options?: { behavior?: "auto" | "smooth" | "instant" }) => Promise<boolean>;
};

const NOWHERE: Bounds = { origin: { x: 0, y: 0 }, size: { width: 0, height: 0 } };

export function ChatQuoteHighlightLayer(props: Props) {
  const version = signal(0);
  const popover = signal<{ markId: string; anchor: Bounds } | null>(null);
  const editing = signal(false);
  let openTimer: ReturnType<typeof setTimeout> | undefined;
  let pendingMarkId: string | undefined;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let flashTimer: ReturnType<typeof setTimeout> | undefined;
  let flashSurface: ChatQuoteHighlightSurface | null = null;

  const stopOpen = () => {
    if (openTimer !== undefined) clearTimeout(openTimer);
    openTimer = undefined;
    pendingMarkId = undefined;
  };
  const stopClose = () => { if (closeTimer !== undefined) clearTimeout(closeTimer); closeTimer = undefined; };
  const close = () => {
    stopOpen();
    stopClose();
    popover.set(null);
    editing.set(false);
  };
  const leave = () => {
    stopOpen();
    if (!editing() && popover() && closeTimer === undefined) closeTimer = setTimeout(() => {
      closeTimer = undefined;
      if (!editing()) close();
    }, 250);
  };
  const clearFlash = () => {
    if (flashTimer !== undefined) clearTimeout(flashTimer);
    flashTimer = undefined;
    flashSurface?.flashQuote(null);
    flashSurface = null;
  };

  const marks = () => { version(); return props.store.getMarks(); };
  const focusedMark = () => { version(); return props.store.getChipFocus() ?? popover()?.markId; };
  const active = () => marks().find((mark) => mark.id === popover()?.markId);

  effect(() => {
    const store = props.store;
    untracked(() => version.update((value) => value + 1));
    return store.subscribe(() => version.update((value) => value + 1));
  });
  effect(() => {
    const surface = props.scrollNode;
    if (!surface) return;
    const items = marks();
    const focused = focusedMark();
    surface.syncMarks(items.map(({ id, messageId, anchor }) => ({ id, messageId, anchor, focused: focused === id })));
  });
  effect(() => {
    if (popover() && !active()) close();
  });

  effect(() => {
    const store = props.store;
    const surface = props.scrollNode;
    void props.sessionKey;
    if (!surface) return;
    let cancelReveal: (() => void) | undefined;
    store.setRevealHandler((messageId, anchor) => {
      cancelReveal?.();
      let live = true;
      let unsubscribeQuote: (() => void) | undefined;
      let unsubscribeIntent: (() => void) | undefined;
      let steps = 0;
      const cancel = () => {
        live = false;
        unsubscribeQuote?.();
        unsubscribeIntent?.();
        if (cancelReveal === cancel) cancelReveal = undefined;
      };
      cancelReveal = cancel;
      unsubscribeIntent = surface.subscribeNavigationIntent(cancel);
      if (!live) unsubscribeIntent();
      const resolve = () => {
        if (!live) return;
        const result = surface.resolveQuote(messageId, anchor);
        if (result.kind === "waiting") return;
        if (result.kind === "next-slice" && steps < 10) {
          steps += 1;
          result.advance();
          return;
        }
        cancel();
        if (result.kind !== "found") return;
        result.reveal();
        clearFlash();
        flashSurface = surface;
        surface.flashQuote({ messageId, anchor });
        flashTimer = setTimeout(clearFlash, 1600);
      };
      void (async () => {
        const loaded = await props.loadHistoryUntilMessage(messageId).catch(() => false);
        if (!live) return;
        if (!loaded) return cancel();
        const before = surface.resolveQuote(messageId, anchor);
        if (anchor.page?.kind !== "ui" || before.kind !== "found") {
          const scrolled = await props.scrollToMessage(messageId, { behavior: "auto" }).catch(() => false);
          if (!live) return;
          if (!scrolled && before.kind === "waiting") return cancel();
        }
        unsubscribeQuote = surface.subscribeQuote(messageId, anchor, resolve);
        if (!live) unsubscribeQuote();
        resolve();
      })();
    });
    const unsubscribePointer = surface.subscribeMarksPointer({
      hover(markId, anchor) {
        stopClose();
        if (editing() || popover()?.markId === markId || pendingMarkId === markId) return;
        stopOpen();
        pendingMarkId = markId;
        openTimer = setTimeout(() => {
          openTimer = undefined;
          pendingMarkId = undefined;
          if (marks().some((mark) => mark.id === markId)) popover.set({ markId, anchor });
        }, 400);
      },
      leave,
      press(markId, anchor) {
        const alreadyOpen = popover()?.markId === markId;
        close();
        if (!alreadyOpen && marks().some((mark) => mark.id === markId)) popover.set({ markId, anchor });
      },
      move(markId, anchor) {
        if (popover()?.markId !== markId) return;
        if (anchor) popover.set({ markId, anchor });
        else close();
      },
    });
    return () => {
      cancelReveal?.();
      clearFlash();
      close();
      unsubscribePointer();
      store.setRevealHandler(null);
      surface.syncMarks([]);
    };
  });
  cleanup(() => { stopOpen(); stopClose(); clearFlash(); });

  const pressedOutside = async ({ pagePosition }: { pagePosition: Point }) => {
    const pressed = await untracked(() => props.scrollNode)?.markAt(pagePosition);
    const open = untracked(popover)?.markId;
    if (open !== undefined && pressed !== open) close();
  };

  const shown = computed(() => active()?.id);
  const anchorRect = () => {
    const { origin, size } = popover()?.anchor ?? NOWHERE;
    return { left: origin.x, top: origin.y, width: size.width, height: size.height, bottom: origin.y + size.height };
  };

  return <>{(() => {
    if (shown() === undefined) return null;
    return (
      <Overlay class="pointer-events-none absolute inset-0" onPressOutside={(event) => void pressedOutside(event)}>
        <ChatQuoteMarkPopover
          anchorRect={anchorRect()}
          testID={props.testID}
          comment={active()?.comment ?? ""}
          editing={editing()}
          onEditingChange={editing.set}
          onSave={(text) => untracked(active)?.updateComment(text) ?? false}
          onHoverChange={(hovered) => { if (hovered) stopClose(); else leave(); }}
          onRemove={() => { untracked(active)?.remove(); close(); }}
        />
      </Overlay>
    );
  })()}</>;
}
