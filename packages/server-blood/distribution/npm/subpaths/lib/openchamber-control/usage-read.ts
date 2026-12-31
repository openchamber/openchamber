import { binding } from '../../native.js';
import { asNonEmptyString } from '../shared/guards.js';
import { OpenChamberControlError } from './error.js';
import type * as API from '../../../contracts/lib/openchamber-control/usage-read.js';
export type * from '../../../contracts/lib/openchamber-control/usage-read.js';

type Quota = Awaited<ReturnType<API.UsageReadDependencies['loadQuota']>>;
type Provider = ReturnType<Quota['listUsagePageProviders']>[number];
type Result = Awaited<ReturnType<Quota['fetchQuotaForProvider']>>;
const select = binding<(providers: Provider[], active: ReadonlySet<Provider['providerId']>) => {
  providers: Provider[]; notConfigured: Provider['providerId'][];
}>('core.usageProviders');
const redact = binding<(result: Result) => Omit<Result, 'accountLabel'>>('core.usagePublic');
const expired = Symbol('timed out');
async function deadline<T>(task: Promise<T>, ms: number) {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<typeof expired>(resolve => { timer = setTimeout(() => resolve(expired), ms); });
  try { return await Promise.race([task, timeout]); }
  finally { clearTimeout(timer); }
}
async function abortable<T>(task: Promise<T>, signal?: AbortSignal) {
  if (!signal) return task;
  const cancelled = () => new OpenChamberControlError('OpenChamber action was cancelled', 499);
  if (signal.aborted) throw cancelled();
  let stop: (() => void) | undefined;
  const abort = new Promise<never>((_, reject) => {
    stop = () => reject(cancelled());
    signal.addEventListener('abort', stop, { once: true });
  });
  try { return await Promise.race([task, abort]); }
  finally { if (stop) signal.removeEventListener('abort', stop); }
}
export const createUsageReadAction: typeof API.createUsageReadAction = ({
  loadQuota, readSettings, listTimeoutMs = 10000, providerTimeoutMs = 30000,
}) => async (input = {}, { signal } = {}) => {
  const settings = await readSettings().catch(() => null);
  if (settings?.agentUsageToolEnabled !== true) throw new OpenChamberControlError('The usage tool is turned off in OpenChamber settings', 403);
  const quota = await loadQuota();
  const known = quota.listUsagePageProviders();
  async function fetchOne({ providerId, providerName }: Provider) {
    let error: string;
    try {
      const result = await deadline(quota.fetchQuotaForProvider(providerId), providerTimeoutMs);
      if (result !== expired) return redact(result);
      error = `No answer within ${Math.round(providerTimeoutMs / 1000)} seconds`;
    } catch (cause) { error = cause instanceof Error ? cause.message : 'Request failed'; }
    return { providerId, providerName, ok: false, configured: true, usage: null, fetchedAt: Date.now(), error };
  }
  async function fetchAll() {
    let listError: string;
    try {
      const ids = await deadline(Promise.resolve().then(() => quota.listConfiguredQuotaProviders()), listTimeoutMs);
      if (ids !== expired) {
        const { providers, notConfigured } = select(known, new Set(ids));
        return { providers: await Promise.all(providers.map(fetchOne)), notConfigured };
      }
      listError = `OpenCode did not say which providers are configured within ${Math.round(listTimeoutMs / 1000)} seconds, so every provider was asked`;
    } catch (error) {
      listError = `Could not read which providers are configured (${error instanceof Error ? error.message : 'unknown error'}), so every provider was asked`;
    }
    return { providers: await Promise.all(known.map(fetchOne)), listError };
  }
  const id = asNonEmptyString(input.providerId);
  if (!id) return abortable(fetchAll(), signal);
  const { providers, notConfigured } = select(known, new Set([id]));
  if (!providers.length) throw new OpenChamberControlError(`Unknown providerId: ${id}. Use one of: ${notConfigured.join(', ')}`, 400);
  return abortable(fetchOne(providers[0]).then(result => ({ providers: [result] })), signal);
};
