import type { OpenCode } from '@opencode/client';
import { z } from 'zod';
import { isRecord } from '../shared/guards.js';

type Client = Pick<ReturnType<typeof OpenCode.make>, 'message' | 'model'>;
const count = z.number().int().nonnegative();
const breakdown = z.object({ input: count, output: count, reasoning: count, cache: z.object({ read: count, write: count }) });
const modelRef = z.object({ providerID: z.string().min(1), id: z.string().min(1) });
const COMPACTION_LIMIT = 50;
type ContextRecord = { type?: unknown; status?: unknown; error?: unknown; tokens?: unknown; model?: unknown };
export const compacted = (row: ContextRecord) =>
  row.type === 'compaction' && row.status === 'completed' && !row.error;
const short = (n: number) => n < 1000 ? String(n) : `${Math.round(n / 100) / 10}k`;

export const contextLine = z.string().max(120).regex(/^Context: [\d.k]+(?:\/[\d.k]+ \(\d+%\))?(?: · \d+ compactions?)?$/u).optional().catch(undefined);

export function contextReading(history: readonly ContextRecord[]) {
  for (const row of history) {
    if (compacted(row)) return;
    if (row.type !== 'assistant' || !isRecord(row.tokens)) continue;
    const total = count.optional().safeParse(row.tokens.total).data;
    const t = total ? undefined : breakdown.safeParse(row.tokens).data;
    const used = total || (t && t.input + t.output + t.reasoning + t.cache.read + t.cache.write);
    if (!used) continue;
    const model = modelRef.safeParse(row.model).data;
    return { used, model };
  }
}

export function formatContext(used: number, limit?: number, compactions?: number) {
  const window = limit ? `/${short(limit)} (${Math.round(used / limit * 100)}%)` : '';
  const times = compactions === undefined ? '' : ` · ${compactions} compaction${compactions === 1 ? '' : 's'}`;
  return `Context: ${short(used)}${window}${times}`;
}

export async function reportContext(client: Client | undefined, sessionID: string, records: unknown[], idleId: string, pageLimit: number) {
  const end = records.findIndex(row => isRecord(row) && row.type === 'idle' && row.id === idleId);
  if (end < 0) return;
  const history = records.slice(end + 1).filter(isRecord);
  const reading = contextReading(history);
  if (reading) {
    const { used, model } = reading;
    let limit: number | undefined;
    const complete = records.length < pageLimit;
    let compactions = complete && history.length === records.length - end - 1 ? history.filter(compacted).length : undefined;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const reads = [];
    if (client && model) reads.push(client.model.list(undefined, options).then(({ data }) => {
      const match = data.find(m => m.providerID === model.providerID && m.id === model.id);
      limit = count.safeParse(match?.limit?.context).data;
    }));
    if (client && !complete && end === 0) reads.push(client.message.list({ sessionID, type: 'compaction', limit: COMPACTION_LIMIT, order: 'desc' }, options).then(page => {
      if (page.data.length < COMPACTION_LIMIT && page.data.every(r => r.type === 'compaction')) compactions = page.data.filter(compacted).length;
    }));
    if (reads.length) {
      const timer = setTimeout(() => controller.abort(), 250);
      await Promise.race([Promise.allSettled(reads), new Promise(resolve => controller.signal.addEventListener('abort', resolve))]);
      clearTimeout(timer);
    }
    return formatContext(used, limit, compactions);
  }
}
