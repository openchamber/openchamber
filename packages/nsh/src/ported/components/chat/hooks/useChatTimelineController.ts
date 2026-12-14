import type { ListRef, ScrollRef } from "nsh";

import type { TurnHistorySignals } from "@/components/chat/lib/turns/historySignals";
import type { ChatMessageEntry } from "@/components/chat/lib/turns/types";
import type { TurnWindowModel } from "@/components/chat/lib/turns/windowTurns";
import type { MessageListHandle } from "@/components/chat/timeline/types";
import { getMemoryLimits, type SessionHistoryMeta } from "@/stores/types/sessionTypes";

import { useLayoutEffect, useMemo, useRef, useState } from "../../../../state/hooks/react";

type ViewportAnchor = ReturnType<MessageListHandle["captureViewportAnchor"]>;
type Anchor = NonNullable<ViewportAnchor>;
type ScrollOptions = Parameters<MessageListHandle["scrollToMessageId"]>[1];
type TimelineList = Pick<MessageListHandle, "scrollToTurnId" | "scrollToMessageId" | "hasMessageRow" |
  "captureViewportAnchor" | "restoreViewportAnchor" | "isHistoryVirtualized">;
type TimelineViewport = { offset: number; contentHeight: number; height: number };

interface Options {
  sessionId: string | null;
  sessionKey: string | null;
  messages: ChatMessageEntry[];
  turnWindowModel: TurnWindowModel;
  historyMeta: SessionHistoryMeta | null;
  scrollRef: { current: ScrollRef | ListRef | null };
  messageListRef: { current: TimelineList | null };
  readViewport?: () => TimelineViewport | null;
  viewportRevision?: number;
  mobile?: boolean;
  loadMoreMessages: (sessionId: string, direction: "up" | "down") => Promise<void>;
  goToBottom: (mode?: "instant" | "smooth", options?: { takeViewport: true }) => void;
  releaseAutoFollow: () => void;
  isPinned: boolean;
  showScrollButton: boolean;
}

export interface UseChatTimelineControllerResult {
  turnIds: string[];
  turnStart: number;
  renderedMessages: ChatMessageEntry[];
  historySignals: TurnHistorySignals;
  isLoadingOlder: boolean;
  pendingRevealWork: boolean;
  activeTurnId: string | null;
  showScrollToBottom: boolean;
  turnWindowModel: TurnWindowModel;
  loadEarlier: (options?: { userInitiated?: boolean }) => Promise<void>;
  loadHistoryUntilMessage: (messageId: string, options: { maxBatches: number; shouldContinue?: () => boolean }) => Promise<boolean>;
  revealBufferedTurns: () => Promise<boolean>;
  resumeToBottom: () => void;
  resumeToBottomInstant: () => Promise<void>;
  scrollToTurn: (turnId: string, options?: ScrollOptions) => Promise<boolean>;
  scrollToMessage: (messageId: string, options?: ScrollOptions) => Promise<boolean>;
  handleHistoryScroll: () => void;
  captureViewportAnchor: () => ViewportAnchor;
  restoreViewportAnchor: (anchor: Anchor) => boolean;
  handleActiveTurnChange: (turnId: string | null) => void;
}

type Bounds = { oldest: string | null; newest: string | null };
type PrependSnapshot = Bounds & {
  viewport: TimelineViewport;
  revision?: number;
  anchor: ViewportAnchor;
  virtualized: boolean;
};
type Lifetime = {
  key: string | null;
  connected: boolean;
  loading: boolean;
  autoFilled: boolean;
  waiters: Set<() => void>;
  renderWaiters: Set<() => void>;
  snapshot: PrependSnapshot | null;
  tracking: (Bounds & { contentHeight: number; revision?: number }) | null;
  lastOffset: number | null;
  interactionUntil: number;
  pin: { turnId: string; until: number } | null;
};

export const isOlderHistoryPrependCommit = (input: {
  previousOldestId: string | null;
  previousNewestId: string | null;
  currentOldestId: string | null;
  currentNewestId: string | null;
}): boolean => Boolean(
  input.previousOldestId && input.currentOldestId && input.currentOldestId !== input.previousOldestId &&
  input.previousNewestId && input.currentNewestId && input.currentNewestId === input.previousNewestId,
);

const boundsOf = (messages: ChatMessageEntry[]): Bounds => ({
  oldest: messages[0]?.info.id ?? null,
  newest: messages.at(-1)?.info.id ?? null,
});

function wasPrepended(before: Bounds, after: Bounds, messages: ChatMessageEntry[]) {
  return isOlderHistoryPrependCommit({
    previousOldestId: before.oldest, previousNewestId: before.newest,
    currentOldestId: after.oldest, currentNewestId: after.newest,
  }) || Boolean(before.oldest && after.oldest && before.oldest !== after.oldest &&
    messages.some(({ info }) => info.id === before.oldest));
}

function newLifetime(key: string | null): Lifetime {
  return {
    key, connected: true, loading: false, autoFilled: false, waiters: new Set(), renderWaiters: new Set(), snapshot: null,
    tracking: null, lastOffset: null, interactionUntil: 0, pin: null,
  };
}

function waitForCommit(waiters: Set<() => void>) {
  return new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      waiters.delete(finish);
      resolve();
    };
    const timer = setTimeout(finish, 250);
    waiters.add(finish);
  });
}

export function useChatTimelineController(options: Options): UseChatTimelineControllerResult {
  const { sessionKey, messages, historyMeta, isPinned, showScrollButton, turnWindowModel: model } = options;
  const historySignals = useMemo<TurnHistorySignals>(() => {
    const more = historyMeta ? !historyMeta.complete : messages.length >= getMemoryLimits().HISTORICAL_MESSAGES;
    return { hasBufferedTurns: false, hasMoreAboveTurns: more, historyLoading: Boolean(historyMeta?.loading), canLoadEarlier: more };
  }, [historyMeta, messages.length]);
  const lifetime = useMemo(() => newLifetime(sessionKey), [sessionKey]);
  const latest = useRef({ options, historySignals, model, lifetime });
  latest.current = { options, historySignals, model, lifetime };
  const [loading, setLoading] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const [activeTurn, setActiveTurn] = useState<string | null>(null);

  useLayoutEffect(() => {
    lifetime.connected = true;
    setLoading(false);
    setRevealing(false);
    setActiveTurn(null);
    return () => {
      lifetime.connected = false;
      lifetime.snapshot = null;
      lifetime.waiters.forEach((finish) => finish());
      lifetime.renderWaiters.forEach((finish) => finish());
    };
  }, [lifetime]);

  useLayoutEffect(() => {
    if (isPinned) setActiveTurn(model.turnIds.at(-1) ?? null);
  }, [isPinned, lifetime, model.turnIds]);

  const actions = useMemo(() => {
    const valid = (owner: Lifetime) => owner.connected && latest.current.lifetime === owner;
    const captureViewportAnchor = () => latest.current.options.messageListRef.current?.captureViewportAnchor() ?? null;
    const restoreViewportAnchor = (anchor: Anchor) => latest.current.options.messageListRef.current?.restoreViewportAnchor(anchor) ?? false;
    const viewport = () => latest.current.options.readViewport?.() ?? null;

    const preservePrepend = () => {
      const { lifetime, options } = latest.current;
      const current = viewport();
      if (!current) return;
      const virtualized = options.messageListRef.current?.isHistoryVirtualized() ?? false;
      const after = boundsOf(options.messages);
      const tracking = lifetime.tracking;
      const snapshot = lifetime.snapshot;
      const before = snapshot ?? tracking;
      const fromHeight = snapshot?.viewport.contentHeight ?? tracking?.contentHeight ?? 0;
      const prepended = before && wasPrepended(before, after, options.messages);
      const revision = options.viewportRevision;
      if (prepended && !virtualized && !options.isPinned && current.contentHeight === fromHeight &&
        revision !== undefined && revision === before.revision) return;
      lifetime.tracking = { ...after, contentHeight: current.contentHeight, revision };
      if (!prepended) {
        if (snapshot) lifetime.snapshot = { ...snapshot, ...after, viewport: current, revision, anchor: captureViewportAnchor() };
        return;
      }
      lifetime.snapshot = null;
      if (options.isPinned) {
        options.goToBottom("instant");
        return;
      }
      if (virtualized && snapshot?.virtualized !== false) return;
      if (snapshot?.anchor && restoreViewportAnchor(snapshot.anchor)) return;
      const growth = current.contentHeight - fromHeight;
      if (!virtualized && growth > 0) {
        options.scrollRef.current?.scrollTo({ y: (snapshot?.viewport.offset ?? current.offset) + growth, animated: false });
      }
    };

    const fetchOlder = async () => {
      const { options, historySignals, lifetime } = latest.current;
      if (!options.sessionId || !lifetime.key || !valid(lifetime) || lifetime.loading || !historySignals.hasMoreAboveTurns) return false;
      const before = options.messages;
      const current = viewport();
      if (current) {
        lifetime.snapshot = {
          ...boundsOf(before), viewport: current, revision: options.viewportRevision, anchor: captureViewportAnchor(),
          virtualized: options.messageListRef.current?.isHistoryVirtualized() ?? false,
        };
      }
      lifetime.loading = true;
      lifetime.interactionUntil = Infinity;
      setLoading(true);
      try {
        await options.loadMoreMessages(options.sessionId, "up");
        if (!valid(lifetime)) return false;
        if (latest.current.options.messages === before) await waitForCommit(lifetime.renderWaiters);
        if (!valid(lifetime)) return false;
        const after = latest.current.options.messages;
        const grew = after.length > before.length || after[0]?.info.id !== before[0]?.info.id;
        if (!grew) lifetime.snapshot = null;
        return grew;
      } catch (error) {
        lifetime.snapshot = null;
        throw error;
      } finally {
        lifetime.loading = false;
        lifetime.interactionUntil = Date.now() + 2_000;
        if (valid(lifetime)) setLoading(false);
      }
    };

    const loadEarlier: UseChatTimelineControllerResult["loadEarlier"] = async (request) => {
      const { options, lifetime } = latest.current;
      if (!valid(lifetime)) return;
      if (request?.userInitiated) options.releaseAutoFollow();
      await fetchOlder();
    };
    const loadHistoryUntilMessage: UseChatTimelineControllerResult["loadHistoryUntilMessage"] = async (messageId, request) => {
      const owner = latest.current.lifetime;
      const permitted = () => valid(owner) && request.shouldContinue?.() !== false;
      const loaded = () => latest.current.options.messageListRef.current?.hasMessageRow(messageId) ??
        latest.current.options.messages.some(({ info }) => info.id === messageId);
      let attempts = 0;
      let waits = 0;
      while (permitted()) {
        if (loaded()) return true;
        const { historySignals } = latest.current;
        if (attempts >= request.maxBatches || !(historySignals.hasMoreAboveTurns || historySignals.historyLoading)) return false;
        if (owner.loading || !historySignals.hasMoreAboveTurns) {
          if (++waits > 40) return false;
          await waitForCommit(owner.waiters);
          continue;
        }
        attempts += 1;
        if (!await fetchOlder().catch(() => false)) return permitted() && loaded();
      }
      return false;
    };
    const scrollTo = async (id: string, kind: "turn" | "message", request?: ScrollOptions) => {
      const { options, lifetime, model } = latest.current;
      if (!id || !options.sessionId || !lifetime.key || !valid(lifetime)) return false;
      options.releaseAutoFollow();
      setRevealing(true);
      try {
        const hasTarget = kind === "turn" ? model.turnIndexById.has(id) : model.messageToTurnIndex.has(id);
        if (!hasTarget) return false;
        const list = options.messageListRef.current;
        const behavior = request?.behavior ?? "auto";
        const scrolled = kind === "turn" ? list?.scrollToTurnId(id, { behavior }) : list?.scrollToMessageId(id, { behavior });
        if (!scrolled) return false;
        const turnId = kind === "turn" ? id : model.messageToTurnId.get(id);
        if (turnId) {
          lifetime.pin = { turnId, until: Date.now() + 2_500 };
          setActiveTurn(turnId);
        }
        return true;
      } finally {
        if (valid(lifetime)) setRevealing(false);
      }
    };
    const resume = (mode: "instant" | "smooth") => {
      setRevealing(false);
      setLoading(false);
      latest.current.options.goToBottom(mode, { takeViewport: true });
    };
    return {
      preservePrepend,
      loadEarlier,
      loadHistoryUntilMessage,
      captureViewportAnchor,
      restoreViewportAnchor,
      revealBufferedTurns: async () => false,
      resumeToBottom: () => resume("smooth"),
      resumeToBottomInstant: async () => resume("instant"),
      scrollToTurn: (id: string, request?: ScrollOptions) => scrollTo(id, "turn", request),
      scrollToMessage: (id: string, request?: ScrollOptions) => scrollTo(id, "message", request),
      handleActiveTurnChange: (turnId: string | null) => {
        const owner = latest.current.lifetime;
        if (owner.pin && owner.pin.turnId !== turnId && Date.now() < owner.pin.until) return;
        owner.pin = null;
        setActiveTurn(turnId);
      },
      handleHistoryScroll: () => {
        const { options, lifetime, historySignals } = latest.current;
        const current = viewport();
        if (options.mobile || !current) return;
        const previousOffset = lifetime.lastOffset;
        lifetime.lastOffset = current.offset;
        if (previousOffset === null || current.offset >= previousOffset || Date.now() < lifetime.interactionUntil ||
          options.isPinned || current.offset >= Math.max(1200, current.height * 1.5) || !historySignals.canLoadEarlier || lifetime.loading) return;
        void loadEarlier({ userInitiated: true });
      },
      autoFill: () => {
        const { options, lifetime, historySignals } = latest.current;
        if (options.mobile || !lifetime.key || lifetime.autoFilled || lifetime.loading || !options.isPinned || !historySignals.canLoadEarlier) return;
        const current = viewport();
        if (!current || current.contentHeight > current.height + 1) return;
        lifetime.autoFilled = true;
        void loadEarlier();
      },
    };
  }, [setActiveTurn, setLoading, setRevealing]);

  useLayoutEffect(() => {
    lifetime.waiters.forEach((finish) => finish());
  }, [historySignals, lifetime, messages]);
  useLayoutEffect(() => {
    lifetime.renderWaiters.forEach((finish) => finish());
  }, [lifetime, messages]);
  useLayoutEffect(() => {
    actions.preservePrepend();
    const frame = requestAnimationFrame(actions.autoFill);
    return () => cancelAnimationFrame(frame);
  }, [actions, lifetime, messages, options.viewportRevision, isPinned, historySignals.canLoadEarlier]);

  return {
    ...actions,
    turnIds: model.turnIds, turnStart: 0, renderedMessages: messages, historySignals,
    isLoadingOlder: loading, pendingRevealWork: revealing, activeTurnId: activeTurn,
    showScrollToBottom: showScrollButton && !revealing, turnWindowModel: model,
  };
}
