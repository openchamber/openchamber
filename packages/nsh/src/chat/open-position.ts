import type { MessageViewportAnchor } from "@/components/chat/lib/scroll/messageViewportAnchor";
import type { UnreadReplyRow } from "@/components/chat/lib/turns/unreadReply";
import { getRuntimeKey } from "@/lib/runtime-switch";

import type { Row, Turn } from "./rows";

export type ListPosition = { readonly index: number; readonly offset: number };
export type RowAnchor = MessageViewportAnchor & { readonly rowKey: string };

const SCROLL_FADE_SIZE = 48;
const MESSAGE_LINK_GAP = 12;
export const UNREAD_REPLY_TOP_GAP = SCROLL_FADE_SIZE + MESSAGE_LINK_GAP;
// messageViewportAnchor.ts's restore hold: done after 30 still frames, given up after 180.
export const ANCHOR_HOLD_STABLE_FRAMES = 30;
export const ANCHOR_HOLD_MAX_FRAMES = 180;

export function findUnreadReply(
  turns: readonly Turn[],
  rows: readonly Row[],
  unreadSince: number | undefined,
  working: boolean,
  messageOfPart: (partId: string) => string | undefined,
): UnreadReplyRow | null {
  if (unreadSince === undefined) return null;
  const asked = turns.filter((turn) => turn.user !== null);
  const last = asked.at(-1);
  const turn = asked.find((candidate) => !(working && candidate === last) && (candidate.assistant.at(-1)?.completed ?? 0) > unreadSince);
  if (!turn) return null;
  const row = rows.find((candidate) => candidate.turnId === turn.id && candidate.kind !== "user");
  if (!row) return null;
  const messageId = row.kind === "text" ? messageOfPart(row.partId) : turn.assistant[0]?.id;
  return messageId === undefined ? null : { rowKey: row.key, messageId };
}

export type VisitedRow = { readonly parentId?: string | null; readonly viewed?: number | null; readonly archived?: number | null };

export function visitBaseline(recorded: { readonly baseline: number | undefined } | null, row: VisitedRow | undefined): number | undefined {
  if (recorded) return recorded.baseline;
  if (!row || row.parentId || row.archived != null) return undefined;
  return row.viewed ?? 0;
}

export function opensAtUnreadStart(unreadIndex: number, endPosition: ListPosition | null): boolean {
  if (!endPosition) return false;
  return unreadIndex < endPosition.index || (unreadIndex === endPosition.index && endPosition.offset > 0.5);
}

const SCROLL_MEMORY_LIMIT = 100;
const positions = new Map<string, RowAnchor>();

// React's useChatColumnScope key: one session id can live on two servers or in two directories.
export const sessionScrollKey = (sessionId: string, directory: string | null): string =>
  JSON.stringify([getRuntimeKey(), directory, sessionId]);

export function readSessionScrollPosition(key: string): RowAnchor | null {
  return positions.get(key) ?? null;
}

export function rememberOutgoingSessionScrollPosition(key: string, atEnd: boolean, anchor: RowAnchor | null): void {
  if (!atEnd && anchor === null) return;
  if (atEnd && !positions.has(key)) return;
  positions.delete(key);
  if (!atEnd && anchor) positions.set(key, anchor);
  if (positions.size > SCROLL_MEMORY_LIMIT) {
    const oldest = positions.keys().next();
    if (!oldest.done) positions.delete(oldest.value);
  }
}
