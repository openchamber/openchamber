import { hasOrchestrator } from '../orchestrator/database.js';
import type { Application } from '../shared/http-contracts.js';
import type { ControlInput } from '../openchamber-control/contracts.js';
import { createMessageId, type DispatchResultMessage } from '../dispatch-results/message.js';
import { formatSyntheticConflictWarning, sendSyntheticWithConflictRecovery } from '../opencode/synthetic-conflict.js';
import { controlErrorFields, OpenChamberControlError } from '../openchamber-control/error.js';
import { configSchema, parseInput, selector, type Batch, type QuotaConfig, type WatchQuery, type WatchReports } from './contracts.js';
import { openWatchStore, type Subscription } from './store.js';
import type { WorkSnapshot } from './attention.js';
import type { WakeChoice } from './contracts.js';
import { FAILURES_TOLD, quotaNews, readSample, type ProviderReading } from './quota.js';

interface Options {
  asleep?: (owner: string, stoppedAt: number) => Promise<boolean>;
  onDeferred?: (owner: string) => void;
  readWork?: (owner: string, requested: string[]) => Promise<WorkSnapshot | null>;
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

export const createWatchRuntime = ({ dataDir, now = Date.now, archiveState, send, readUsage, recordReport, onDeferred, lead, readWork, asleep }: Options) => {
  let store: ReturnType<typeof openWatchStore> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let running: Promise<void> | undefined;
  let again = false;
  const changed = new Set<string>();
  let allOwners = false;
  const rotatedDeliveries = new Set<string>();
  const open = () => {
    if (stopped) throw new OpenChamberControlError('Watch is stopping', 503);
    return store ??= openWatchStore(dataDir, now);
  };
  const existing = () => store ?? (hasOrchestrator(dataDir, 'watch') ? open() : undefined);
  let sessionsBusy: ((owner: string) => Promise<boolean | null>) | undefined;
  const cursor = (owner: string) => open().attention.cursor(owner);
  const started = (owner: string, assignments?: { item: string; choice: WakeChoice | false }[], after?: number) => {
    if (stopped) return;
    const cancel = open().attention.started(owner, assignments, after);
    if (after !== undefined) void reconcile(owner);
    return () => { if (!stopped) cancel?.(); };
  };
  const validateGroup = (owner: string, choices: WakeChoice[]) => {
    const groups = new Map<string, { total: number; count: number }>();
    const saved = existing()?.attention.read(owner).requests ?? [];
    if (choices.some(c => c.group && !saved.some(r => r.choice.group === c.group))) {
      throw new OpenChamberControlError('Use true, false or {note} for wakeOnDone.', 400);
    }
    for (const { group, total } of [...saved.map(r => r.choice), ...choices]) {
      if (!group || !total) continue;
      const members = groups.get(group) ?? { total, count: 0 };
      if (members.total !== total || ++members.count > total) {
        throw new OpenChamberControlError(`The pending wake expects ${members.total} assignments.`, 400);
      }
      groups.set(group, members);
    }
  };
  const reports: WatchReports = {
    replaceChild: (owner, previous, next) => existing()?.attention.replaceChild(owner, previous, next),
    isLead: lead.check,
    completed: (owner, child, machine) => existing()?.completed(owner, child, machine) ?? false,
    observeSessions: (read) => { sessionsBusy = read; },
    accept: async (owner, id, message, wake) => {
      const isLead = await lead.check(owner);
      if (isLead && message.metadata.leftover) return true;
      await recordReport(owner, id, message);
      const admission = (isLead ? open() : existing())?.accept(owner, id, message, wake, isLead);
      if (admission === 'deferred') {
        onDeferred?.(owner);
        void reconcile(owner);
      }
      return admission === 'deferred' || admission === 'replay';
    },
    acceptNote: async (owner, note) => {
      if (stopped) throw new Error('Watch is stopping');
      if (!await lead.check(owner)) return false;
      const taken = open().acceptNote(owner, note);
      if (taken) void reconcile(owner);
      return taken;
    },
    matches: (owner, child) => lead.known(owner) || (existing()?.matches(owner, child) ?? false),
    pendingChildren: (owner) => existing()?.pendingChildren(owner) ?? [],
    check: (owner) => {
      if (!stopped && lead.known(owner) && existing()?.attention.read(owner).armed) void reconcile(owner);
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
    if (config.mode === 'batch') {
      const isLead = await lead.check(owner);
      if (stopped) return;
      return isLead ? open().retireBatches(owner) : open().advance(sub, null);
    }
    let reading = reads.get(config.providerId);
    if (!reading) {
      reading = readUsage(config.providerId);
      reads.set(config.providerId, reading);
    }
    const value = await reading.then((raw) => readSample(config, raw)).catch(() => null);
    if (stopped) return;
    const notice = !value
      ? sub.failures + 1 !== FAILURES_TOLD || sub.unavailable ? undefined : `Cannot check ${config.providerId} ${config.window}. Check usage access or stop this watch.`
      : sub.sample ? quotaNews(config, sub.sample, value) ?? undefined : undefined;
    open().advance(sub, now() + config.minutes * 60_000, notice, value);
  };
  const deliver = async (batch: Batch) => {
    const state = await archiveState(batch.sessionID);
    if (stopped) return;
    if (state === 'unknown') throw new Error('Cannot read Watch owner');
    if (state === 'archived') return open().archive(batch.sessionID);
    if (['batch', 'overview'].includes(batch.metadata.kind) && await lead.check(batch.sessionID)) {
      if (!stopped) open().retireBatches(batch.sessionID);
      return;
    }
    if (stopped || !open().hasDelivery(batch.id)) return;
    let deliveredId = batch.id;
    try {
      const outcome = await sendSyntheticWithConflictRecovery(batch.id, {
        now,
        isCurrent: () => !stopped && open().hasDelivery(deliveredId),
        send: async (id) => {
          const obsolete = batch.stoppedAt !== undefined && asleep && !await asleep(batch.sessionID, batch.stoppedAt);
          if (stopped || !open().hasDelivery(id)) return false;
          if (batch.silence && !open().stillSilent(batch.silence)) {
            open().ack(id);
            return false;
          }
          if (obsolete) {
            open().attention.discardStop(batch.sessionID);
            return false;
          }
          const current = open().openQuestions(batch);
          if (!current) {
            open().ack(id);
            return false;
          }
          await send(id === batch.id ? current : { ...current, id, metadata: { ...current.metadata, batchId: id } });
        },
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
      if (outcome === 'aborted') {
        rotatedDeliveries.delete(deliveredId);
        return;
      }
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
  const arm = (ms: number, pendingOnly = false) => {
    clearTimeout(timer);
    if (stopped) return;
    timer = setTimeout(() => { void (pendingOnly ? drainPending() : reconcile()); }, Math.max(0, ms));
    timer.unref?.();
  };
  const checkWork = async (owner: string) => {
    const checkedAt = now();
    const current = open().attention.read(owner);
    if (!current.armed || (!sessionsBusy && !readWork)) return;
    const requested = current.requests.filter(r => !r.done).map(r => r.item);
    const work = readWork ? await readWork(owner, requested) : { busy: false, completed: [] };
    if (stopped) return;
    const busy = work?.busy || !sessionsBusy ? work?.busy : await sessionsBusy(owner);
    if (stopped) return;
    if (!work || busy == null) throw new Error('Team activity unknown');
    open().attention.settle(owner, current.revision, { ...work, busy }, checkedAt);
  };
  const held = new Set<string>();
  const deliverAlarms = async (owner: string, alarms: Batch[]) => {
    const ready = alarms.filter(b => b.stoppedAt === undefined);
    const [first] = alarms;
    if (!ready.length) return first && deliver(first);
    if (asleep) {
      held.add(owner);
      if (!await asleep(owner, Infinity)) return;
      held.delete(owner);
    }
    if (stopped) return;
    const db = open();
    db.attention.discardStop(owner);
    const silence = ready.find(b => b.silence);
    if (silence) {
      await deliver(silence);
      if (ready.length > 1) again = true;
      return;
    }
    const retry = ready.find(b => b.sealed);
    if (retry) {
      await deliver(retry);
      if (ready.length > 1) again = true;
      return;
    }
    const batch = db.seal(ready);
    if (batch) await deliver(batch);
  };
  const drain = async () => {
    const db = existing();
    if (!db) return;
    const reads = new Map<string, Promise<ProviderReading>>();
    const results = await Promise.allSettled([...db.due().map((sub) => processDue(sub, reads)), ...db.ownersWithOldWatches().map(async (owner) => {
      if (await lead.check(owner) && !stopped) db.retireBatches(owner);
    })]);
    if (stopped) return;
    const owners = allOwners ? db.attention.owners() : [...changed];
    changed.clear();
    allOwners = false;
    const deliveries = db.deliveries().filter(b => b.metadata.kind !== 'alarm');
    const [sent, checked] = await Promise.all([
      Promise.allSettled(deliveries.map(deliver)),
      Promise.allSettled(owners.map(checkWork)),
    ]);
    if (stopped) return;
    const pending = new Map<string, Batch[]>();
    for (const b of db.deliveries()) {
      if (b.metadata.kind !== 'alarm') continue;
      const entries = pending.get(b.sessionID) ?? [];
      entries.push(b);
      pending.set(b.sessionID, entries);
    }
    for (const owner of held) if (!pending.has(owner)) held.delete(owner);
    const alarms = await Promise.allSettled([...pending].map(([owner, entries]) => deliverAlarms(owner, entries)));
    if (stopped) return;
    const failed = [...results, ...sent, ...checked, ...alarms].find((r) => r.status === 'rejected');
    if (failed) {
      allOwners = true;
      throw failed.reason;
    }
    const due = db.next();
    if (held.size || due !== null) arm(Math.min(held.size ? RETRY : Infinity, due === null ? Infinity : due - now()));
  };
  const reconcile = (owner?: string): Promise<void> => {
    if (stopped) return Promise.resolve();
    if (owner) changed.add(owner);
    else allOwners = true;
    return drainPending();
  };
  const drainPending = (): Promise<void> => {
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
        arm(0, true);
      }
    });
    return running;
  };
  const subscriptions = (owner: string) => existing()?.subscriptions(owner) ?? [];
  const readQuota = (owner: string, afterSeq: number) => existing()?.readQuota(owner, afterSeq) ?? [];
  const read = (owner: string, input: WatchQuery, descending = false) => existing()?.read(owner, input, descending)
    ?? { subscriptions: [], events: [], cursor: null, hasMore: false };
  const execute = async (owner: string, action: string, input: ControlInput & { action?: string }) => {
    const isLead = await lead.check(owner);
    if (isLead) existing()?.retireBatches(owner);
    if (action === 'watch.read') return read(owner, input);
    if (action === 'watch.list') return { subscriptions: subscriptions(owner) };
    const { watchId } = parseInput(selector.safeParse(input));
    const { action: _action, watchId: _id, ...parameters } = input;
    const config = action === 'watch.start' ? parseInput(configSchema.safeParse(parameters)) : undefined;
    if (isLead && config && config.mode !== 'quota') throw new OpenChamberControlError('Leads wake once per assignment. Use lead.wake to change it or wait.start for an alarm.', 400);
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
    held.delete(owner);
    try {
      const db = existing();
      if (deleted) db?.forget(owner);
      else db?.archive(owner);
    } catch (error) {
      console.warn('[watch] could not clear session subscriptions', failure(controlErrorFields(error)) ?? 'unavailable');
    }
  };
  const workChanged = (owner: string, running: boolean, ownResult = false) => {
    if (stopped) return;
    if (running) {
      started(owner);
      return;
    }
    if (ownResult) existing()?.attention.ownResult(owner);
    reports.check(owner);
  };
  const wakes = {
    read: (owner: string) => existing()?.attention.read(owner) ?? { requests: [], revision: '' },
    change: (owner: string, item: string, choice: WakeChoice | false, revision: string) => {
      if (!open().attention.change(owner, item, choice, revision)) throw new OpenChamberControlError('Work changed. Read lead.board and retry.', 409);
      void reconcile(owner);
    },
  };
  const idle = (owner: string) => { if (held.has(owner)) void reconcile(owner); };
  return { subscriptions, reports, started, workChanged, cursor, validateGroup, execute, registerRoutes, read, readQuota, reconcile, stop, remove, wakes, idle };
};
