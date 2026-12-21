import { opencodeClient } from '@/lib/opencode/client';
import { findMessagePageItem } from '@/lib/opencode/messagePaging';
import type { Part, ToolPart } from '@/lib/opencode/model';
import { renderedPage } from '@/lib/opencode/tools';
import type { SharedPage } from '../shareDocument';

export type SentPageSource = { part: ToolPart; page: SharedPage; directory: string };

export async function readSentPageSource(sessionId: string, callId: string, isCurrent: () => boolean): Promise<SentPageSource> {
  const session = await opencodeClient.getSessionUnscoped(sessionId);
  if (!isCurrent() || session.id !== sessionId || !session.directory) throw new Error('Source chat unavailable');
  const matches = (part: Part): part is ToolPart => part.type === 'tool' && part.sessionID === sessionId && part.callID === callId;
  const item = await findMessagePageItem(sessionId, ({ parts }) => parts.some(matches), { order: 'desc', isCurrent }, session.directory);
  const part = item?.parts.find(matches);
  const page = part && renderedPage(part.tool, part.state);
  if (!part || !page?.share || !(page.ui || page.html)) throw new Error('Shared page unavailable');
  return { part, page: { ...page, share: page.share }, directory: session.directory };
}
