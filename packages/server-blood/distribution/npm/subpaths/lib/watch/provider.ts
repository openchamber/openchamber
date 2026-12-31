import { binding } from '../../native.js';
import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import { continuation, excerpt, type Transcript } from './continuation.js';

export const PROVIDER_TIMEOUT = 600000;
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
type Decision = false | 'busy' | 'retry' | 'older' | { since: number; error?: string | undefined };
const probe = binding<(records: Transcript, now: number, canPage: boolean, timeout: number) => Decision>('watch.probe');
type Shells = Awaited<ReturnType<SessionClient['shell']['list']>>['data'];
const busy = binding<(shells: Shells, session: string) => boolean>('watch.shellBusy');
export async function unanswered(client: SessionClient, sessionID: string, now: number): Promise<Probe> {
  const options = { signal: AbortSignal.timeout(10000) };
  const [active, page, info] = await Promise.all([
    client.session.active(options),
    client.message.list({ sessionID, order: 'desc', limit: 100 }, options),
    client.session.get({ sessionID }, options),
  ]);
  if (!active[sessionID]) return false;
  const records = [...page.data];
  const cursors = new Set<string>();
  let cursor = page.cursor?.next;
  let decision = probe(records, now, !!cursor, PROVIDER_TIMEOUT);
  while (decision === 'older') {
    if (!cursor || cursors.has(cursor)) return 'retry';
    cursors.add(cursor);
    const older = await client.message.list({ sessionID, cursor, limit: 100 }, options);
    records.push(...older.data);
    cursor = older.data.length ? older.cursor?.next : undefined;
    decision = probe(records, now, !!cursor, PROVIDER_TIMEOUT);
  }
  if (typeof decision !== 'object') return decision;
  const [shells, jobs] = await Promise.all([
    client.shell.list({ location: { directory: info.location.directory } }, options),
    client.experimental.job.list({ sessionID, descendants: true, status: 'running' }, options),
  ]);
  if (jobs.length || busy(shells.data, sessionID)) return 'busy';
  return {
    since: decision.since, at: now, error: decision.error && excerpt(decision.error, 500),
    continuation: continuation(sessionID, records),
  };
}
export const providerFailure = ({ since, at, error }: ProviderStall): string =>
  `model provider did not answer (${new Date(since).toISOString()} to ${new Date(at).toISOString()})${error ? `: ${error}` : ''}`;
