import { isLinkIdentifier } from '@/lib/router/messageFocus';

type NoteOrigin = { sessionId: string; messageId?: string };

export type PinnedRowInput = {
  sessionId: string | null;
  messageIds: readonly string[];
  missingMessageIds: ReadonlySet<string>;
  revertMessageId: string | null;
  pins: { notes: readonly string[]; plans: readonly string[] } | null;
  notes: readonly { id: string; body: string; origin?: NoteOrigin | null }[];
  plans: readonly { id: string; title: string }[];
};

export type PinnedRowItem =
  | { kind: 'message'; key: string; messageId: string }
  | { kind: 'note'; key: string; noteId: string; body: string; messageId: string | null }
  | { kind: 'plan'; key: string; planId: string; title: string };

type PinnedRowAction =
  | { type: 'reveal'; messageId: string }
  | { type: 'note'; noteId: string }
  | { type: 'plan'; planId: string };

const noteBelongs = (origin: NoteOrigin | null | undefined, sessionId: string | null): boolean => (
  origin === null || (origin !== undefined && sessionId !== null && origin.sessionId === sessionId)
);

export const listPinnedRowItems = ({
  sessionId, messageIds, missingMessageIds, revertMessageId, pins, notes, plans,
}: PinnedRowInput): PinnedRowItem[] => {
  const items: PinnedRowItem[] = [];
  for (const messageId of messageIds) {
    if (missingMessageIds.has(messageId)) continue;
    if (revertMessageId !== null && messageId >= revertMessageId) continue;
    items.push({ kind: 'message', key: `message:${messageId}`, messageId });
  }
  if (!pins) return items;

  const noteIds = new Set(pins.notes);
  const seenNotes = new Set<string>();
  for (const note of notes) {
    if (!noteIds.has(note.id) || seenNotes.has(note.id) || !noteBelongs(note.origin, sessionId)) continue;
    seenNotes.add(note.id);
    const messageId = note.origin?.messageId;
    items.push({
      kind: 'note',
      key: `note:${note.id}`,
      noteId: note.id,
      body: note.body,
      messageId: messageId && isLinkIdentifier(messageId) ? messageId : null,
    });
  }

  const planIds = new Set(pins.plans);
  const seenPlans = new Set<string>();
  for (const plan of plans) {
    if (!planIds.has(plan.id) || seenPlans.has(plan.id)) continue;
    seenPlans.add(plan.id);
    items.push({ kind: 'plan', key: `plan:${plan.id}`, planId: plan.id, title: plan.title });
  }
  return items;
};

export const collapsedPinnedRowItem = (items: readonly PinnedRowItem[]): PinnedRowItem | null => {
  let lastMessage: PinnedRowItem | null = null;
  for (const item of items) {
    if (item.kind === 'message') lastMessage = item;
  }
  return lastMessage ?? items[0] ?? null;
};

export const pinnedRowAction = (item: PinnedRowItem): PinnedRowAction => {
  if (item.kind === 'message') return { type: 'reveal', messageId: item.messageId };
  if (item.kind === 'plan') return { type: 'plan', planId: item.planId };
  return item.messageId ? { type: 'reveal', messageId: item.messageId } : { type: 'note', noteId: item.noteId };
};

export const pinnedNoteLabel = (body: string): string => body.trim().split('\n')[0]?.trim() || body.trim();
