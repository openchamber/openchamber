import { binding } from '../../native.js';
import { readActivity, readBackgroundResult } from './activity.js';
import type * as Context from '../../../contracts/lib/session-assist/context.js';
import type { AssistMessage, AssistContext } from '../../../contracts/lib/session-assist/contracts.js';

export const excerpt = binding<typeof Context.excerpt>('core.excerpt');
export const newestContentId = binding<typeof Context.newestContentId>('core.newestContent');
const records = binding<(data: readonly object[], ids: Set<string>, messages: AssistMessage[], activity: typeof readActivity,
  background: typeof readBackgroundResult, terminal: RegExp) => AssistMessage[]>('core.assistRecords');
const turns = binding<(messages: AssistMessage[], more: boolean) => AssistContext | null | undefined>('core.assistTurns');
const terminal = /\n*<terminal_context>\n[\s\S]*?\n<\/terminal_context>\s*$/;

export const loadAssistContext: typeof Context.loadAssistContext = async ({ readPage, signal }) => {
  const ids = new Set<string>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  let messages: AssistMessage[] = [];
  for (let pageIndex = 0; pageIndex < 8; pageIndex++) {
    signal.throwIfAborted();
    const page = await readPage({ limit: 50, cursor });
    signal.throwIfAborted();
    if (!Array.isArray(page?.data)) throw new Error('Session message page is unavailable');
    messages = records(page.data, ids, messages, readActivity, readBackgroundResult, terminal);
    const next = page.cursor?.next;
    const result = turns(messages, typeof next === 'string' && next.length > 0 && pageIndex < 7);
    if (result !== undefined) return result;
    if (!next || cursors.has(next)) throw new Error('Session message pagination made no progress');
    cursors.add(next);
    cursor = next;
  }
  return null;
};
