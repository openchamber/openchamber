import { hasOrchestrator } from '../orchestrator/database.js';
import type { Application } from '../shared/http-contracts.js';
import type { ControlInput } from '../openchamber-control/contracts.js';
import { createMessageId, type DispatchResultMessage } from '../dispatch-results/message.js';
import { formatSyntheticConflictWarning, sendSyntheticWithConflictRecovery } from '../opencode/synthetic-conflict.js';
import { controlErrorFields, OpenChamberControlError } from '../openchamber-control/error.js';
import { configSchema, parseInput, selector, type Batch, type QuotaConfig, type WatchQuery, type WatchReports } from './contracts.js';
import { openWatchStore, OPENING_LIMIT, type Subscription } from './store.js';
import { describeTeam, type ReadTeam } from '../dispatch-results/team-standing.js';
import { quotaNews, readSample, type ProviderReading } from './quota.js';

interface Options {
  onDeferred?: (owner: string) => void;
  readTeam?: ReadTeam;
  dataDir: string;
  now?: () => number;
  archiveState: (owner: string) => Promise<'active' | 'archived' | 'unknown'>;
  send: (batch: Batch) => Promise<void>;
  readUsage: (providerId: string) => Promise<ProviderReading>;
  lead: { known: (owner: string) => boolean; check: (owner: string) => Promise<boolean> };
  recordReport: (owner: string, id: string, message: DispatchResultMessage) => void | Promise<void>;
}

const RETRY = 30_000;
const failure = (fields: ReturnType<typeof controlErrorFields>) => fields?._tag ?? fields?.status ?? fields?.statusCode;

export const createWatchRuntime = ({ dataDir, now = Date.now, archiveState, send, readUsage, recordReport, onDeferred, lead, readTeam = async () => null }: Options) => {
  let store: ReturnType<typeof openWatchStore> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let running: Promise<void> | undefined;
  let again = false;
  const rotatedDeliveries = new Set<string>();
  const open = () => {
    if (stopped) throw new OpenChamberControlError('Watch is stopping', 503);
    return store ??= openWatchStore(dataDir, now);
  };
  const existing = () => store ?? (hasOrchestrator(dataDir, 'watch') ? open() : undefined);
  const reports: WatchReports = {
    accept: async (owner, id, message, wake) => {
      const isLead = await lead.check(owner);
      await recordReport(owner, id, message);
      const admission = (isLead ? open() : existing())?.accept(owner, id, message, wake, isLead);
      if (admission === 'deferred') {
        onDeferred?.(owner);
        void reconcile();
      }
      return admission === 'deferred' || admission === 'replay';
    },
    acceptNote: async (owner, note) => {
      if (stopped || !await lead.check(owner)) return false;
      const taken = open().acceptNote(owner, note);
      if (taken) void reconcile();
      return taken;
    },
    matches: (owner, child) => lead.known(owner) || (existing()?.matches(owner, child) ?? false),
    pendingChildren: (owner) => existing()?.pendingChildren(owner) ?? [],
    flush: (owner, { everyoneStopped }) => {
      if (stopped || !lead.known(owner) || !reports.pendingChildren(owner).length) return;
      open().flush(owner, everyoneStopped);
      void reconcile();
    },
  };
  const sample = async (config: QuotaConfig) => readSample(config, await readUsage(config.providerId));
  const processDue = async (sub: Subscription, reads: Map<string, Promise<ProviderReading>>) => {
    const { config, owner } = sub;
    if (config.mode === 'immediate' || stopped) return;
    const state = await archiveState(owner);
    if (state === 'unknown') throw new Error('Cannot read Watch owner');
    if (stopped) return;
    if (state === 'archived') return open().archive(owner);
    if (config.mode === 'batch') return open().advance(sub, null);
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
    open().advance(sub, now() + config.minutes * 60_000, notice, value);
  };
  const withOpening = async ({ early, ...batch }: Batch): Promise<Batch> => {
    const team = early ? await readTeam(batch.sessionID).catch(() => null) : null;
    return team ? { ...batch, text: `${describeTeam(team, now()).slice(0, OPENING_LIMIT - 1)}\n${batch.text}` } : batch;
  };
  const deliver = async (batch: Batch) => {
    const state = await archiveState(batch.sessionID);
    if (stopped) return;
    if (state === 'unknown') throw new Error('Cannot read Watch owner');
    if (state === 'archived') return open().archive(batch.sessionID);
    const message = await withOpening(batch);
    if (stopped || !open().hasDelivery(batch.id)) return;
    let deliveredId = batch.id;
    try {
      const outcome = await sendSyntheticWithConflictRecovery(batch.id, {
        now,
        isCurrent: () => !stopped && open().hasDelivery(deliveredId),
        send: (id) => send(id === message.id ? message : { ...message, id, metadata: { ...message.metadata, batchId: id } }),
        rotateId: rotatedDeliveries.has(batch.id)
          ? undefined
          : async (conflictingId) => {
            if (stopped) return null;
            const nextId = createMessageId(now());
            if (!open().rotateDeliveryId(conflictingId, nextId)) return null;
            rotatedDeliveries.delete(conflictingId);
            rotatedDeliveries.add(nextId);
            deliveredId = nextId;
            return nextId;
          },
        onConflict: (event) => console.warn(formatSyntheticConflictWarning('watch', { sessionID: batch.sessionID, entityId: batch.metadata.watchId }, event)),
      });
      if (outcome === 'aborted') return;
    } catch (error) {
      if (stopped) return;
      const code = failure(controlErrorFields(error));
      if (code === 404 || code === 'SessionNotFoundError') {
        rotatedDeliveries.delete(deliveredId);
        return open().forget(batch.sessionID);
      }
      throw error;
    }
    rotatedDeliveries.delete(deliveredId);
    if (!stopped) open().ack(deliveredId);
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
