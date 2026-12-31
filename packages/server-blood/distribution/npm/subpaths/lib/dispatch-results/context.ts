import { z } from 'zod';
import { binding } from '../../native.js';
import { isRecord } from '../shared/guards.js';
import type * as API from '../../../contracts/lib/dispatch-results/context.js';

const count = z.number().int().nonnegative();
const tokens = z.object({ input: count, output: count, reasoning: count, cache: z.object({ read: count, write: count }) });
const ref = z.object({ providerID: z.string().min(1), id: z.string().min(1) });
export const contextLine = z.string().max(120).regex(/^Context: [\d.k]+(?:\/[\d.k]+ \(\d+%\))?(?: · \d+ compactions?)?$/u).optional().catch(undefined);
export const compacted = binding<typeof API.compacted>('dispatch.compacted');
export const formatContext = binding<typeof API.formatContext>('dispatch.format');
const read = binding<(history: Parameters<typeof API.contextReading>[0], total: typeof count, breakdown: typeof tokens,
  model: typeof ref) => ReturnType<typeof API.contextReading>>('dispatch.reading');
export const contextReading: typeof API.contextReading = history => read(history, count, tokens, ref);
export const reportContext: typeof API.reportContext = async (client, sessionID, records, idleId, pageLimit) => {
  const end = records.findIndex(row => isRecord(row) && row.type === 'idle' && row.id === idleId);
  if (end < 0) return;
  const history = records.slice(end + 1).filter(isRecord);
  const sample = contextReading(history);
  if (!sample) return;
  const complete = records.length < pageLimit;
  let times = complete && history.length === records.length - end - 1 ? history.filter(compacted).length : undefined;
  let limit;
  const { model, used } = sample;
  const controller = new AbortController();
  const options = { signal: controller.signal };
  const reads = [];
  if (client && model) reads.push(client.model.list(undefined, options).then(({ data }) => {
    const info = data.find(row => row.providerID === model.providerID && row.id === model.id);
    limit = count.safeParse(info?.limit?.context).data;
  }));
  if (client && !complete && end === 0) reads.push(client.message.list({
    sessionID, type: 'compaction', limit: 50, order: 'desc',
  }, options).then(({ data }) => {
    if (data.length < 50 && data.every(row => row.type === 'compaction')) times = data.filter(compacted).length;
  }));
  if (reads.length) {
    const timeout = setTimeout(() => controller.abort(), 250);
    await Promise.race([Promise.allSettled(reads), new Promise(resolve => controller.signal.addEventListener('abort', resolve))]);
    clearTimeout(timeout);
  }
  return formatContext(used, limit, times);
};
