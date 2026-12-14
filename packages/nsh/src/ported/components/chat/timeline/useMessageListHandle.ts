import { useLayoutEffect, useRef } from "react";
import type { ForwardedRef, RefObject } from "react";

import type { MessageViewportAnchor, ViewportAnchorAlignment } from "@/components/chat/lib/scroll/messageViewportAnchor";
import type { UnreadReplyRow } from "@/components/chat/lib/turns/unreadReply";
import type { MessageListHandle, RenderRow } from "@/components/chat/timeline/types";
import type { useTimelineRowIndexes } from "@/components/chat/timeline/useTimelineRowIndexes";

type ItemBox = { top: number; height: number };
type MessageBox = ItemBox & { messageId: string; slice?: string; stuck?: boolean };

export type TimelineListSurface = {
  viewport: () => { offset: number; height: number; maxOffset: number } | null;
  row: (key: string) => ItemBox | null;
  message: (id: string, kind: "message" | "reasoning" | "fold", slice?: string) => ItemBox | null;
  turn: (id: string) => ItemBox | null;
  mountedMessages: () => Iterable<MessageBox>;
  scrollToOffset: (offset: number, animated: boolean) => void;
  scrollToIndex: (index: number) => void;
  scrollToEnd: () => void;
  onUserScrollIntent: (release: () => void) => () => void;
};

type Options = {
  sessionKey: string;
  listRef: RefObject<TimelineListSurface | null>;
  rows: readonly Pick<RenderRow, "key">[];
  indexes: ReturnType<typeof useTimelineRowIndexes>;
  expandTurnActivity: (turnId: string) => boolean;
  unreadReply: UnreadReplyRow | null;
  isReasoningRevealTarget?: (messageId: string) => boolean;
};

const STABLE_FRAMES = 30;
const MAX_FRAMES = 180;
const PIXEL_TOLERANCE = 0.5;
const MESSAGE_JUMP_GAP_PX = 50;

function captureAnchor(list: TimelineListSurface): MessageViewportAnchor | null {
  const viewport = list.viewport();
  if (!viewport) return null;
  let best: MessageBox | null = null;
  let fallback: MessageBox | null = null;
  for (const message of list.mountedMessages()) {
    if (message.top + message.height <= viewport.offset + 1) continue;
    if (!fallback || message.top < fallback.top) fallback = message;
    if ((!best || message.top < best.top) && !(message.stuck && message.top <= viewport.offset + 1)) best = message;
  }
  const chosen = best ?? fallback;
  if (!chosen) return null;
  const anchor = { messageId: chosen.messageId, offsetTop: chosen.top - viewport.offset };
  return chosen.slice ? { ...anchor, slice: chosen.slice } : anchor;
}

export function useMessageListHandle(ref: ForwardedRef<MessageListHandle>, options: Options) {
  const { sessionKey, listRef, rows, indexes, expandTurnActivity, unreadReply, isReasoningRevealTarget } = options;
  const cancel = useRef<(() => void) | null>(null);
  useLayoutEffect(() => () => cancel.current?.(), [sessionKey, listRef]);

  useLayoutEffect(() => {
    if (!ref) return;
    const { messageIndexMap, turnIndexMap, rowIndexByKey, foldKeysByMessageId, turnByAssistantMessageId } = indexes;
    const reveal = (id: string) => {
      const keys = new Set(foldKeysByMessageId.get(id));
      const reasoningTurn = isReasoningRevealTarget?.(id) ? turnByAssistantMessageId.get(id) : undefined;
      if (reasoningTurn) keys.add(reasoningTurn);
      let changed = false;
      for (const key of keys) changed = expandTurnActivity(key) || changed;
      return changed;
    };
    const messageBox = (list: TimelineListSurface, id: string) => {
      const reasoning = isReasoningRevealTarget?.(id) ? list.message(id, "reasoning") : null;
      return reasoning ?? list.message(id, "message") ?? list.message(id, "fold");
    };
    const anchorBox = (list: TimelineListSurface, anchor: MessageViewportAnchor) => {
      const row = anchor.rowKey === undefined ? null : list.row(anchor.rowKey);
      if (row) return row;
      return anchor.slice && rowIndexByKey.has(`step:${anchor.messageId}:${anchor.slice}`)
        ? list.message(anchor.messageId, "message", anchor.slice) : messageBox(list, anchor.messageId);
    };
    const showIndex = (list: TimelineListSurface, index: number) => {
      if (index < 0 || index >= rows.length) return false;
      list.scrollToIndex(index);
      return true;
    };
    const scroll = (list: TimelineListSurface, target: number, animated = false): ViewportAnchorAlignment => {
      const viewport = list.viewport();
      if (!viewport) return "missing";
      const destination = Math.max(0, Math.min(viewport.maxOffset, target));
      if (Math.abs(destination - viewport.offset) <= PIXEL_TOLERANCE) return "aligned";
      list.scrollToOffset(destination, animated);
      return "moved";
    };
    const settle = (list: TimelineListSurface, readTop: () => number | undefined, readInset: () => number) => {
      cancel.current?.();
      let frame: number | undefined;
      let stable = 0;
      let frames = 0;
      let active = true;
      let stopScroll: (() => void) | undefined;
      const stop = () => {
        if (!active) return;
        active = false;
        if (frame !== undefined) cancelAnimationFrame(frame);
        stopScroll?.();
        if (cancel.current === stop) cancel.current = null;
      };
      const run = () => {
        if (!active || listRef.current !== list) { stop(); return; }
        const top = readTop();
        if (top !== undefined) stable = scroll(list, top - readInset()) === "aligned" ? stable + 1 : 0;
        frames += 1;
        if (stable >= STABLE_FRAMES || frames >= MAX_FRAMES) stop();
        else frame = requestAnimationFrame(run);
      };
      cancel.current = stop;
      stopScroll = list.onUserScrollIntent(stop);
      if (!active) { stopScroll(); return; }
      frame = requestAnimationFrame(run);
    };
    const alignViewportAnchor = (anchor: MessageViewportAnchor): ViewportAnchorAlignment => {
      const list = listRef.current;
      const index = (anchor.rowKey === undefined ? undefined : rowIndexByKey.get(anchor.rowKey))
        ?? (anchor.slice ? rowIndexByKey.get(`step:${anchor.messageId}:${anchor.slice}`) : undefined)
        ?? messageIndexMap.get(anchor.messageId);
      if (!list?.viewport() || index === undefined) return "missing";
      const expanded = anchor.rowKey === undefined && reveal(anchor.messageId);
      const box = expanded ? null : anchorBox(list, anchor);
      if (box) return scroll(list, box.top - anchor.offsetTop);
      return showIndex(list, index) ? "moved" : "missing";
    };

    const handle: MessageListHandle = {
      scrollToTurnId(turnId, options) {
        cancel.current?.();
        const list = listRef.current;
        const index = turnIndexMap.get(turnId);
        if (!list?.viewport() || index === undefined) return false;
        reveal(turnId);
        const find = () => list.turn(turnId)?.top;
        const top = find();
        const animated = options?.behavior === "smooth";
        if (top === undefined ? !showIndex(list, index) : scroll(list, top, animated) === "missing") return false;
        if (!animated) settle(list, find, () => 0);
        return true;
      },
      scrollToMessageId(messageId, options) {
        cancel.current?.();
        const list = listRef.current;
        const index = messageIndexMap.get(messageId);
        if (!list?.viewport() || index === undefined) return false;
        reveal(messageId);
        const find = () => messageBox(list, messageId)?.top;
        const top = find();
        const animated = options?.behavior === "smooth";
        if (top === undefined ? !showIndex(list, index) : scroll(list, top - MESSAGE_JUMP_GAP_PX, animated) === "missing") return false;
        if (!animated) settle(list, find, () => MESSAGE_JUMP_GAP_PX);
        return true;
      },
      holdViewportAnchor(anchor) {
        const list = listRef.current;
        if (list?.viewport()) settle(list, () => anchorBox(list, anchor)?.top, () => anchor.offsetTop);
      },
      isHistoryVirtualized: () => true,
      captureViewportAnchor: () => listRef.current ? captureAnchor(listRef.current) : null,
      restoreViewportAnchor: (anchor) => alignViewportAnchor(anchor) !== "missing",
      alignViewportAnchor,
      unreadReplyStart() {
        const index = unreadReply ? rowIndexByKey.get(unreadReply.rowKey) : undefined;
        return unreadReply && index !== undefined ? { anchor: unreadReply, index } : null;
      },
      hasMessageRow: (messageId) => messageIndexMap.has(messageId),
      scrollToBottom: () => listRef.current?.scrollToEnd(),
    };
    if ("current" in ref) {
      ref.current = handle;
      return () => { if (ref.current === handle) ref.current = null; };
    }
    ref(handle);
    return () => { ref(null); };
  }, [ref, listRef, rows, indexes, expandTurnActivity, unreadReply, isReasoningRevealTarget]);
}
