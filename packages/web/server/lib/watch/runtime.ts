import { hasOrchestrator } from '../orchestrator/database.js';
import type { Application } from '../shared/http-contracts.js';
import type { ControlInput } from '../openchamber-control/contracts.js';
import type { DispatchResultMessage } from '../dispatch-results/message.js';
import { controlErrorFields, OpenChamberControlError } from '../openchamber-control/error.js';
import { configSchema, parseInput, selector, type Batch, type QuotaConfig, type WatchQuery, type WatchReports } from './contracts.js';
import { openWatchStore, type Subscription } from './store.js';
import { quotaNews, readSample, type ProviderReading } from './quota.js';

interface Options {
  onDeferred?: (owner: string) => void;
  dataDir: string;
  now?: () => number;
  archiveState: (owner: string) => Promise<'active' | 'archived' | 'unknown'>;
  send: (batch: Batch) => Promise<void>;
  readUsage: (providerId: string) => Promise<ProviderReading>;
  recordReport: (owner: string, id: string, message: DispatchResultMessage) => void | Promise<void>;
}

const RETRY = 30_000;
const failure = (fields: ReturnType<typeof controlErrorFields>) => fields?._tag ?? fields?.status ?? fields?.statusCode;

export const createWatchRuntime = ({ dataDir, now = Date.now, archiveState, send, readUsage, recordReport, onDeferred }: Options) => {
  let store: ReturnType<typeof openWatchStore> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let running: Promise<void> | undefined;
  let again = false;
  const open = () => {
    if (stopped) throw new OpenChamberControlError('Watch is stopping', 503);
    return store ??= openWatchStore(dataDir, now);
  };
  const existing = () => store ?? (hasOrchestrator(dataDir, 'watch') ? open() : undefined);
  const reports: WatchReports = {
    accept: async (owner, id, message, wake) => {
      await recordReport(owner, id, message);
      const admission = existing()?.accept(owner, id, message, wake);
      if (admission === 'deferred') onDeferred?.(owner);
      return admission === 'deferred' || admission === 'replay';
    },
    matches: (owner, child) => existing()?.matches(owner, child) ?? false,
    pendingChildren: (owner) => existing()?.pendingChildren(owner) ?? [],
  };
  const sample = async (config: QuotaConfig) => readSample(config, await readUsage(config.providerId));
  const processDue = async (sub: Subscription, reads: Map<string, Promise<ProviderReading>>) => {
    const { config, owner } = sub;
    if (!('minutes' in config) || stopped) return;
    const state = await archiveState(owner);
    if (state === 'unknown') throw new Error('Cannot read Watch owner');
    if (stopped) return;
    if (state === 'archived') return open().archive(owner);
    const next = () => now() + config.minutes * 60_000;
    if (config.mode !== 'quota') {
      open().advance(sub, next(), config.mode === 'overview' ? 'Scheduled overview of new reports since the last check.' : undefined);
      return;
    }
    let reading = reads.get(config.providerId);
    if (!reading) {
      reading = readUsage(config.providerId);
      reads.set(config.providerId, reading);
    }
    const value = await reading.then((raw) => readSample(config, raw)).catch(() => null);
    if (stopped) return;
    const notice = !value
      ? sub.unavailable ? undefined : `Cannot check ${config.providerId} ${config.window}. Check usage access or stop this watch.`
      : sub.sample ? quotaNews(config, sub.sample, value) ?? undefined : undefined;
    open().advance(sub, next(), notice, value);
  };
  const deliver = async (batch: Batch) => {
    const state = await archiveState(batch.sessionID);
    if (stopped) return;
    if (state === 'unknown') throw new Error('Cannot read Watch owner');
    if (state === 'archived') return open().archive(batch.sessionID);
    if (!open().hasDelivery(batch.id)) return;
    try {
      await send(batch);
    } catch (error) {
      if (stopped) return;
      const code = failure(controlErrorFields(error));
      if (code === 404 || code === 'SessionNotFoundError') return open().forget(batch.sessionID);
      if (code !== 409 && code !== 'ConflictError') throw error;
    }
    if (!stopped) open().ack(batch.id);
  };
  const arm = (ms: number) => {
    clearTimeout(timer);
    if (stopped) return;
    timer = setTimeout(() => { void reconcile(); }, Math.max(0, ms));
    timer.unref?.();
  };
  const drain = async () => {
    const db = existing();
    if (!db) return;
    const reads = new Map<string, Promise<ProviderReading>>();
    const results = await Promise.allSettled(db.due().map((sub) => processDue(sub, reads)));
    if (stopped) return;
    const sent = await Promise.allSettled(db.deliveries().map(deliver));
    if (stopped) return;
    const failed = [...results, ...sent].find((r) => r.status === 'rejected');
    if (failed) throw failed.reason;
    const due = db.next();
    if (due !== null) arm(due - now());
  };
  const reconcile = (): Promise<void> => {
    if (stopped) return Promise.resolve();
    if (running) {
      again = true;
      return running;
    }
    clearTimeout(timer);
    running = drain().catch((cause: unknown) => {
      console.warn('[watch] could not complete delivery; retrying', failure(controlErrorFields(cause)) ?? 'unavailable');
      arm(RETRY);
    }).finally(() => {
      running = undefined;
      if (again && !stopped) {
        again = false;
        arm(0);
      }
    });
    return running;
  };
  const subscriptions = (owner: string) => existing()?.subscriptions(owner) ?? [];
  const readQuota = (owner: string, afterSeq: number) => existing()?.readQuota(owner, afterSeq) ?? [];
  const read = (owner: string, input: WatchQuery, descending = false) => existing()?.read(owner, input, descending)
    ?? { subscriptions: [], events: [], cursor: null, hasMore: false };
  const execute = async (owner: string, action: string, input: ControlInput & { action?: string }) => {
    if (action === 'watch.read') return read(owner, input);
    if (action === 'watch.list') return { subscriptions: subscriptions(owner) };
    const { watchId } = parseInput(selector.safeParse(input));
    const { action: _action, watchId: _id, ...parameters } = input;
    const config = action === 'watch.start' ? parseInput(configSchema.safeParse(parameters)) : undefined;
    const initial = config?.mode === 'quota' ? await sample(config) : null;
    if (config && await archiveState(owner) !== 'active') throw new OpenChamberControlError('Watch needs an active session', 409);
    const result = open().replace(owner, watchId, config, initial);
    void reconcile();
    return result;
  };
  const registerRoutes = (app: Application) => {
    app.get('/api/openchamber/sessions/:sessionId/watch', (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        const owner = req.params.sessionId;
        if (!owner) return res.status(400).json({ error: 'Missing session id' });
        res.json(read(owner, req.query, true));
      } catch (error) {
        if (error instanceof OpenChamberControlError) return res.status(Number(error.statusCode)).json({ error: error.message });
        return res.status(503).json({ error: 'Could not read watch activity' });
      }
    });
  };
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    store?.close();
    store = undefined;
  };
  const remove = (owner: string, deleted: boolean) => {
    if (stopped) return;
    try {
      const db = existing();
      if (deleted) db?.forget(owner);
      else db?.archive(owner);
    } catch (error) {
      console.warn('[watch] could not clear session subscriptions', failure(controlErrorFields(error)) ?? 'unavailable');
    }
  };
  return { subscriptions, reports, execute, registerRoutes, read, readQuota, reconcile, stop, remove };
};
