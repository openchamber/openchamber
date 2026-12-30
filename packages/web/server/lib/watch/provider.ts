import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import { continuation, excerpt, type Transcript } from './continuation.js';

export const PROVIDER_TIMEOUT = 10 * 60_000;
export const progressEvents = new Set([
  'session.text.delta', 'session.reasoning.delta', 'session.tool.input.delta',
  'session.tool.called', 'session.tool.progress', 'session.tool.success', 'session.tool.failed',
]);

export interface ProviderStall {
  since: number;
  at: number;
  error?: string | undefined;
  continuation?: string | undefined;
}
export type Probe = false | 'busy' | 'retry' | ProviderStall;

function retrySeries(records: Transcript) {
  let first;
  let last;
  let more = true;
  for (const [index, step] of records.entries()) {
    if (step.type !== 'assistant') {
      more = false;
      break;
    }
    if (!step.retry) {
      if (!index && !step.content.length && !step.time.completed) continue;
      more = false;
      break;
    }
    last ??= step.retry;
    first = step.time.completed ?? step.time.created;
    if (step.retry.attempt === 1 || step.content.length) {
      more = false;
      break;
    }
  }
  return last && first !== undefined ? { first, last, more } : undefined;
}

export async function unanswered(client: SessionClient, sessionID: string, now: number): Promise<Probe> {
  const options = { signal: AbortSignal.timeout(10000) };
  const [active, page, info] = await Promise.all([
    client.session.active(options),
    client.message.list({ sessionID, order: 'desc', limit: 100 }, options),
    client.session.get({ sessionID }, options),
  ]);
  const step = page.data[0];
  if (!active[sessionID] || step?.type !== 'assistant') return false;
  if (step.content.some(part => part.type === 'tool' && part.state.status === 'running')) return 'busy';
  const records = [...page.data];
  let retry = retrySeries(records);
  let cursor = page.cursor?.next;
  while (retry?.more && cursor && now < retry.first + 30 * 60000) {
    const older = await client.message.list({ sessionID, cursor, limit: 100 }, options);
    if (!older.data.length) break;
    records.push(...older.data);
    retry = retrySeries(records);
    cursor = older.cursor?.next;
  }
  if (retry) {
    const due = Math.max(step.time.created, retry.last.at) + PROVIDER_TIMEOUT;
    if (now < Math.min(due, retry.first + 30 * 60000)) return 'retry';
  } else if (step.time.created > now - PROVIDER_TIMEOUT || (step.time.completed && !step.error)) return false;
  const [shells, jobs] = await Promise.all([
    client.shell.list({ location: { directory: info.location.directory } }, options),
    client.experimental.job.list({ sessionID, descendants: true, status: 'running' }, options),
  ]);
  if (jobs.length || shells.data.some(shell => shell.status === 'running' && shell.metadata?.sessionID === sessionID)) return 'busy';
  const error = retry?.last.error.message ?? step.error?.message;
  return {
    since: retry?.first ?? step.time.created, at: now,
    error: error && excerpt(error, 500),
    continuation: continuation(sessionID, records),
  };
}

export const providerFailure = ({ since, at, error }: ProviderStall) =>
  `model provider did not answer (${new Date(since).toISOString()} to ${new Date(at).toISOString()})${error ? `: ${error}` : ''}`;
