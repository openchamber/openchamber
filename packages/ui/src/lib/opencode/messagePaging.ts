import { opencodeClient, type MessagePage } from './client';
import type { Message, Part } from './model';

export type MessagePageItem = { info: Message; parts: Part[] };

type FindMessagePageItemOptions = {
  order?: 'asc' | 'desc';
  isCurrent?: () => boolean;
} & ({ requireComplete: true; limit?: never } | { requireComplete?: false; limit?: number });

export async function findMessagePageItem(
  sessionId: string,
  matches: (item: MessagePageItem) => boolean,
  options: FindMessagePageItemOptions = {},
  directory?: string | null,
): Promise<MessagePageItem | null> {
  const seenCursors = new Set<string>();
  const assertCurrent = () => {
    if (options.isCurrent?.() === false) throw new Error('runtime changed');
  };
  let cursor: string | undefined;
  let anchorID: string | undefined;
  for (;;) {
    const page: MessagePage = await opencodeClient.getSessionMessages(
      sessionId,
      cursor ? { cursor } : { limit: options.limit, order: options.order },
      directory,
    );
    assertCurrent();
    const next = page.cursor.next;
    const repeated = next !== undefined && seenCursors.has(next);
    if (options.requireComplete && next !== undefined && (!next || repeated || page.items.length === 0)) {
      throw new Error('Session history pagination made no progress');
    }
    const found = page.items.find(matches);
    if (found) return found;
    if (!next || repeated) {
      if (options.requireComplete && anchorID && page.items.length === 0) {
        await opencodeClient.getSessionMessage(sessionId, anchorID, directory);
        assertCurrent();
      }
      return null;
    }
    seenCursors.add(next);
    cursor = next;
    anchorID = page.items.at(-1)?.info.id;
  }
}
