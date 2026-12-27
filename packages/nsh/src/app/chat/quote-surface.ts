import { cleanup, effect, untracked } from "nsh";
import type { Accessor, GestureResponderEvent, MouseEvent, Point } from "nsh";

import { UNREAD_REPLY_TOP_GAP } from "../../chat/open-position";
import type { TranscriptView } from "../../chat/Transcript";
import type { createTranscriptStore } from "../../stores/transcript";
import type { ChatQuoteHighlightSurface } from "../../ui/chat-quote-highlight-layer";
import type { createEntryPosition } from "./entry-position";

type Pointer = Parameters<ChatQuoteHighlightSurface["subscribeMarksPointer"]>[0];

const TAP_SLOP = 8;

export function createQuoteSurface(input: {
  transcript: ReturnType<typeof createTranscriptStore>;
  view: Accessor<TranscriptView | null>;
  takeViewport: () => void;
  loadUntilMessage: ReturnType<typeof createEntryPosition>["loadUntilMessage"];
}) {
  const { transcript } = input;
  const { quotes } = transcript;
  const intents = new Set<() => void>();
  const changes = new Set<() => void>();
  let marked: readonly string[] = [];
  let pointer: Pointer | null = null;
  let over: Point | null = null;
  let reading = false;
  let follow: number | undefined;
  let down: Point | null = null;
  let stopHold: (() => void) | null = null;

  effect(() => {
    transcript.revision();
    transcript.rows();
    untracked(() => changes.forEach((change) => change()));
  });

  const readPointer = async () => {
    if (reading) return;
    reading = true;
    try {
      while (over) {
        const point = over;
        const hit = await quotes.markAt(point);
        if (!over) return;
        if (hit) pointer?.hover(hit.id, hit.bounds);
        else pointer?.leave();
        if (over === point) return;
      }
    } finally {
      reading = false;
    }
  };

  const stopWatching = quotes.watchPlaces(() => {
    if (!pointer || marked.length === 0 || follow !== undefined) return;
    follow = requestAnimationFrame(() => {
      follow = undefined;
      for (const id of marked) void quotes.boundsOf(id).then((bounds) => pointer?.move(id, bounds));
    });
  });
  cleanup(() => {
    stopWatching();
    if (follow !== undefined) cancelAnimationFrame(follow);
    quotes.mark([]);
    quotes.flash(null);
  });

  const rowKeyOf = (row: number) => (row >= 0 ? transcript.rows()[row]?.key : undefined);

  const surface: ChatQuoteHighlightSurface = {
    syncMarks(next) {
      marked = next.map(({ id }) => id);
      quotes.mark(next);
    },
    resolveQuote(messageId, anchor) {
      if (transcript.rowOfMessage(messageId) < 0) return { kind: "waiting" };
      const partId = quotes.partOf({ messageId, anchor });
      const rowKey = partId === null ? undefined : rowKeyOf(transcript.rowOfTextPart(messageId, partId));
      if (rowKey === undefined) return { kind: "missing" };
      return {
        kind: "found",
        reveal: () => {
          stopHold?.();
          stopHold = input.view()?.holdMatch({ rowKey, messageId, offsetTop: UNREAD_REPLY_TOP_GAP }, quotes.measureFlash) ?? null;
        },
      };
    },
    flashQuote(quote) {
      if (!quote) {
        stopHold?.();
        stopHold = null;
      }
      quotes.flash(quote);
    },
    subscribeQuote(_messageId, _anchor, onChange) {
      changes.add(onChange);
      return () => { changes.delete(onChange); };
    },
    subscribeNavigationIntent(onIntent) {
      intents.add(onIntent);
      return () => { intents.delete(onIntent); };
    },
    subscribeMarksPointer(handlers) {
      pointer = handlers;
      return () => { if (pointer === handlers) pointer = null; };
    },
    markAt: async (point) => (await quotes.markAt(point))?.id ?? null,
  };

  return {
    surface,
    interrupt: () => intents.forEach((intent) => intent()),
    moved({ pagePosition, pressedButton }: Pick<MouseEvent, "pagePosition" | "pressedButton">) {
      if (pressedButton !== null || !quotes.anyDrawn()) return;
      over = pagePosition;
      void readPointer();
    },
    left() {
      if (!over) return;
      over = null;
      pointer?.leave();
    },
    pressed(event: Pick<GestureResponderEvent, "pageX" | "pageY" | "pointerType">) {
      intents.forEach((intent) => intent());
      const point = { x: event.pageX, y: event.pageY };
      down = event.pointerType === "mouse" ? null : point;
    },
    released(event: Pick<GestureResponderEvent, "pageX" | "pageY">) {
      const from = down;
      down = null;
      if (!from || Math.hypot(event.pageX - from.x, event.pageY - from.y) > TAP_SLOP || untracked(transcript.selection)) return;
      void quotes.markAt(from).then((hit) => { if (hit) pointer?.press(hit.id, hit.bounds); });
    },
    loadHistoryUntilMessage: (messageId: string) => transcript.rowOfMessage(messageId) >= 0
      ? Promise.resolve(true)
      : new Promise<boolean>((resolve) => {
        input.loadUntilMessage(messageId, { found: () => resolve(true), missing: () => resolve(false), interrupted: () => resolve(false) });
      }),
    async scrollToMessage(messageId: string) {
      const rowKey = rowKeyOf(transcript.rowOfMessage(messageId));
      const view = input.view();
      if (rowKey === undefined || !view) return false;
      input.takeViewport();
      view.holdAnchor({ rowKey, messageId, offsetTop: UNREAD_REPLY_TOP_GAP });
      return true;
    },
  };
}
