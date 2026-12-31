import { createHash } from 'node:crypto';
import { binding } from '../../native.js';
import { readStoredOpenCodeCredentials } from '../opencode/auth.js';
import { mapLimited } from '../shared/map-limited.js';
import { readClaudeAccountUsage } from './providers/claude/index.js';
import { readCodexAccountUsage } from './providers/codex.js';
import type { listAccountUsage as List } from '../../../contracts/lib/quota/accounts.js';

type Usage = Awaited<ReturnType<typeof List>>[number];
type Account = Pick<Usage, 'providerId' | 'id' | 'integrationId' | 'label'>;
type Target = { account: Account } & ({ status: 'unsupported' | 'missing' } |
  { status: 'expired' | 'current'; accessToken: string; accountId: string | null; method: string });
type State = { status: Usage['status']; reading: Usage['reading']; retryAt?: number };
type Cache = { state: State; until: number };
type Entries = Awaited<ReturnType<typeof readStoredOpenCodeCredentials>>;
type Response = Awaited<ReturnType<typeof readClaudeAccountUsage | typeof readCodexAccountUsage>>;
const select = binding<{
  (entries: Entries, providers: readonly string[], now: number, count: true): Record<string, number>;
  (entries: Entries, providers: readonly string[], now: number, count: false): Target[];
}>('quota.targets');
const previous = binding<(cache: Cache | undefined, status: string, pending: Promise<State> | undefined,
  now: number, refresh: boolean, aborted: boolean) => State | Promise<State> | null>('quota.previous');
const settle = binding<(map: Map<string, Cache>, key: string, now: number, result: Response, prior?: Cache) => State>('quota.settle');
const cache = new Map<string, Cache>();
const inFlight = new Map<string, Promise<State>>();

export async function countReadableAccounts(providers: readonly string[]) {
  return select(await readStoredOpenCodeCredentials(), providers, Date.now(), true);
}
async function read(target: Target, refresh: boolean, deadline: AbortSignal) {
  const { account, status } = target;
  if (!('accessToken' in target)) return { ...account, status, reading: null };
  const { providerId, integrationId, id } = account;
  const { accountId, accessToken, method } = target;
  const digest = createHash('sha256').update(accessToken).digest('hex');
  const key = JSON.stringify([providerId, integrationId, id, method, accountId, digest]);
  const prior = cache.get(key);
  let state = previous(prior, status, inFlight.get(key), Date.now(), refresh, deadline.aborted);
  if (!state) {
    const request = providerId === 'claude' ? readClaudeAccountUsage : readCodexAccountUsage;
    state = request({ accessToken, accountId }, deadline)
      .catch(() => ({ status: 'transient' } as const))
      .then(result => settle(cache, key, Date.now(), result, prior))
      .finally(() => inFlight.delete(key));
    inFlight.set(key, state);
  }
  return { ...account, ...await state };
}
export async function listAccountUsage(providers: readonly string[], refresh: boolean) {
  const targets = select(await readStoredOpenCodeCredentials(), providers, Date.now(), false);
  const deadline = AbortSignal.timeout(25000);
  const results = await mapLimited(targets, 4, target => target ? read(target, refresh, deadline) : null);
  return results.filter(row => row !== null);
}
