import { binding } from '../../native.js';
import { isOperatorChildSession, sessionParentId } from '../session-lineage.js';
import type { restoreAfterSend as Restore } from '../../../contracts/lib/openchamber-sessions/archived-subsessions.js';

type Client = Parameters<typeof Restore>[0];
type Rows = Awaited<ReturnType<Client['session']['list']>>['data'];
const children = binding<(rows: Rows, root: string, parent: typeof sessionParentId) => string[]>('core.archiveChildren');

async function archived(client: Client, root: string) {
  const rows: Rows = [];
  const cursors = new Set<string>();
  let cursor: string | null | undefined;
  do {
    const page = await client.session.list(cursor ? { cursor } : { archived: true, limit: 200 });
    if (!page?.data?.length) break;
    rows.push(...page.data);
    cursor = page.cursor?.next;
    if (!cursor || cursors.has(cursor)) break;
    cursors.add(cursor);
  } while (cursor);
  return children(rows, root, sessionParentId);
}

export const restoreAfterSend: typeof Restore = async (client, archive, id, sender) => {
  try {
    const session = await client.session.get({ sessionID: id });
    const parent = sessionParentId(session);
    const own = !!parent && parent === sender && !session.parentID && isOperatorChildSession(session);
    if (parent && !own) return false;
    const stamp = await archive.archivedAt(id);
    if (!stamp) return false;
    const descendants = own ? [] : await archived(client, id);
    if (stamp !== await archive.archivedAt(id)) return false;
    if ((await archive.unarchive([id])).failedIds.length) return false;
    if (descendants.length) await archive.unarchive(descendants);
    return own;
  } catch (error) {
    console.warn(`[openchamber-sessions] could not restore ${id} after a send:`, error instanceof Error ? error.message : error);
    return false;
  }
};
