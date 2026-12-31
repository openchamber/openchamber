import { binding } from '../../native.js';
import { hasOrchestrator } from '../orchestrator/database.js';
import { createMessageId } from '../dispatch-results/message.js';
import { formatSyntheticConflictWarning, sendSyntheticWithConflictRecovery } from '../opencode/synthetic-conflict.js';
import { controlErrorFields, OpenChamberControlError } from '../openchamber-control/error.js';
import { configSchema, parseInput, selector, type Batch, type WakeChoice, type WatchReports } from './contracts.js';
import { openWatchStore, type Subscription } from './store.js';
import { FAILURES_TOLD, quotaNews, readSample, type ProviderReading } from './quota.js';
import type { createWatchRuntime as Create } from '../../../contracts/lib/watch/runtime.js';

type Runtime = ReturnType<typeof Create>;
const groupIssue = binding<(saved: WakeChoice[], choices: WakeChoice[]) => string | undefined>('watch.group');
function failure<T>(cause: T) {
  const fields = controlErrorFields(cause);
  return fields?._tag ?? fields?.status ?? fields?.statusCode;
}
export const createWatchRuntime: typeof Create = options => {
  const { dataDir, now = Date.now, lead, archiveState, readUsage, readWork, send, recordReport, asleep, onDeferred } = options;
  const changed = new Set<string>();
  const rotated = new Set<string>();
  const held = new Set<string>();
  let all = false;
  let stopped = false;
  let again = false;
  let running: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sessionsBusy: Parameters<WatchReports['observeSessions']>[0] | undefined;
  let store: ReturnType<typeof openWatchStore> | undefined;
  function open() {
    if (stopped) throw new OpenChamberControlError('Watch is stopping', 503);
    return store ??= openWatchStore(dataDir, now);
  }
  const existing = () => store ?? (hasOrchestrator(dataDir, 'watch') ? open() : undefined);
  const started: Runtime['started'] = (owner, requests, after) => {
    if (stopped) return;
    const undo = open().attention.started(owner, requests, after);
    if (after !== undefined) void reconcile(owner);
    return () => { if (!stopped) undo?.(); };
  };
  const reports: WatchReports = {
    replaceChild: (owner, previous, next) => existing()?.attention.replaceChild(owner, previous, next),
    isLead: lead.check,
    completed: (owner, child, machine) => existing()?.completed(owner, child, machine) ?? false,
    matches: (owner, child) => lead.known(owner) || (existing()?.matches(owner, child) ?? false),
    pendingChildren: owner => existing()?.pendingChildren(owner) ?? [],
    observeSessions(read) { sessionsBusy = read; },
    check(owner) {
      if (!stopped && lead.known(owner) && existing()?.attention.read(owner).armed) void reconcile(owner);
    },
    async accept(owner, id, message, wake) {
      const active = await lead.check(owner);
      if (active && message.metadata.leftover) return true;
      await recordReport(owner, id, message);
      const result = (active ? open() : existing())?.accept(owner, id, message, wake, active);
      if (result === 'deferred') {
        onDeferred?.(owner);
        void reconcile(owner);
      }
      return result === 'deferred' || result === 'replay';
    },
    async acceptNote(owner, note) {
      if (stopped) throw new Error('Watch is stopping');
      if (!await lead.check(owner)) return false;
      const accepted = open().acceptNote(owner, note);
      if (accepted) void reconcile(owner);
      return accepted;
    },
  };
  async function processDue(sub: Subscription, reads: Map<string, Promise<ProviderReading>>) {
    const { config, owner } = sub;
    if (stopped || config.mode === 'immediate') return;
    const state = await archiveState(owner);
    if (state === 'unknown') throw new Error('Cannot read Watch owner');
    if (stopped) return;
    if (state === 'archived') return open().archive(owner);
    if (config.mode === 'batch') {
      const active = await lead.check(owner);
      if (!stopped) return active ? open().retireBatches(owner) : open().advance(sub, null);
      return;
    }
    const reading = reads.get(config.providerId) ?? readUsage(config.providerId);
    reads.set(config.providerId, reading);
    const sample = await reading.then(raw => readSample(config, raw)).catch(() => null);
    if (stopped) return;
    let notice;
    if (sample && sub.sample) notice = quotaNews(config, sub.sample, sample) ?? undefined;
    if (!sample && sub.failures + 1 === FAILURES_TOLD && !sub.unavailable) {
      notice = `Cannot check ${config.providerId} ${config.window}. Check usage access or stop this watch.`;
    }
    open().advance(sub, now() + config.minutes * 60000, notice, sample);
  }
  async function deliver(batch: Batch) {
    const { sessionID, stoppedAt, metadata } = batch;
    const state = await archiveState(sessionID);
    if (stopped) return;
    if (state === 'unknown') throw new Error('Cannot read Watch owner');
    if (state === 'archived') return open().archive(sessionID);
    if (['batch', 'overview'].includes(metadata.kind) && await lead.check(sessionID)) {
      if (!stopped) open().retireBatches(sessionID);
      return;
    }
    if (stopped || !open().hasDelivery(batch.id)) return;
    let current = batch.id;
    async function rotateId(previous: string) {
      if (stopped) return null;
      const id = createMessageId(now());
      if (!open().rotateDeliveryId(previous, id)) return null;
      rotated.delete(previous);
      rotated.add(id);
      current = id;
      return id;
    }
    try {
      const result = await sendSyntheticWithConflictRecovery(batch.id, {
        now, isCurrent: () => !stopped && open().hasDelivery(current),
        rotateId: rotated.has(batch.id) ? undefined : rotateId,
        onConflict: event => console.warn(formatSyntheticConflictWarning('watch', { sessionID, entityId: metadata.watchId }, event)),
        async send(id) {
          const obsolete = stoppedAt !== undefined && asleep && !await asleep(sessionID, stoppedAt);
          if (stopped || !open().hasDelivery(id)) return false;
          if (batch.silence && !open().stillSilent(batch.silence)) {
            open().ack(id);
            return false;
          }
          if (obsolete) {
            open().attention.discardStop(sessionID);
            return false;
          }
          const current = open().openQuestions(batch);
          if (!current) {
            open().ack(id);
            return false;
          }
          await send(id === batch.id ? current : { ...current, id, metadata: { ...current.metadata, batchId: id } });
        },
      });
      rotated.delete(current);
      if (result !== 'aborted' && !stopped) open().ack(current);
    } catch (error) {
      if (stopped) return;
      const code = failure(error);
      if (code !== 404 && code !== 'SessionNotFoundError') throw error;
      rotated.delete(current);
      open().forget(sessionID);
    }
  }
  async function checkWork(owner: string) {
    const at = now();
    const state = open().attention.read(owner);
    if (!state.armed || (!readWork && !sessionsBusy)) return;
    const requested = state.requests.filter(row => !row.done).map(row => row.item);
    const work = readWork ? await readWork(owner, requested) : { busy: false, completed: [] };
    if (stopped) return;
    const busy = work?.busy || !sessionsBusy ? work?.busy : await sessionsBusy(owner);
    if (stopped) return;
    if (!work || busy == null) throw new Error('Team activity unknown');
    open().attention.settle(owner, state.revision, { ...work, busy }, at);
  }
  async function deliverAlarms(owner: string, alarms: Batch[]) {
    const ready = alarms.filter(batch => batch.stoppedAt === undefined);
    if (!ready.length) return alarms[0] && deliver(alarms[0]);
    if (asleep) {
      held.add(owner);
      if (!await asleep(owner, Infinity)) return;
      held.delete(owner);
    }
    if (stopped) return;
    open().attention.discardStop(owner);
    const alone = ready.find(batch => batch.silence) ?? ready.find(batch => batch.sealed);
    const batch = alone ?? open().seal(ready);
    if (batch) await deliver(batch);
    if (alone && ready.length > 1) again = true;
  }
  function arm(delay: number, pending = false) {
    clearTimeout(timer);
    if (stopped) return;
    timer = setTimeout(() => { void (pending ? drainPending() : reconcile()); }, Math.max(0, delay));
    timer.unref?.();
  }
  async function drain() {
    const db = existing();
    if (!db) return;
    const reads = new Map<string, Promise<ProviderReading>>();
    const due = db.due().map(sub => processDue(sub, reads));
    const old = db.ownersWithOldWatches().map(async owner => {
      if (await lead.check(owner) && !stopped) db.retireBatches(owner);
    });
    const processed = await Promise.allSettled([...due, ...old]);
    if (stopped) return;
    const owners = all ? db.attention.owners() : [...changed];
    all = false;
    changed.clear();
    const pending = db.deliveries().filter(batch => batch.metadata.kind !== 'alarm');
    const [sent, checked] = await Promise.all([Promise.allSettled(pending.map(deliver)), Promise.allSettled(owners.map(checkWork))]);
    if (stopped) return;
    const alarms = Map.groupBy(db.deliveries().filter(batch => batch.metadata.kind === 'alarm'), batch => batch.sessionID);
    for (const owner of held) if (!alarms.has(owner)) held.delete(owner);
    const notified = await Promise.allSettled([...alarms].map(([owner, batches]) => deliverAlarms(owner, batches)));
    if (stopped) return;
    const error = [...processed, ...sent, ...checked, ...notified].find(result => result.status === 'rejected');
    if (error) {
      all = true;
      throw error.reason;
    }
    const next = db.next();
    if (held.size || next !== null) arm(Math.min(held.size ? 30000 : Infinity, next === null ? Infinity : next - now()));
  }
  function drainPending(): Promise<void> {
    if (running) {
      again = true;
      return running;
    }
    clearTimeout(timer);
    running = drain().catch(error => {
      console.warn('[watch] could not complete delivery; retrying', failure(error) ?? 'unavailable');
      arm(30000);
    }).finally(() => {
      running = undefined;
      if (again && !stopped) {
        again = false;
        arm(0, true);
      }
    });
    return running;
  }
  function reconcile(owner?: string) {
    if (stopped) return Promise.resolve();
    if (owner) changed.add(owner);
    else all = true;
    return drainPending();
  }
  const subscriptions: Runtime['subscriptions'] = owner => existing()?.subscriptions(owner) ?? [];
  const read: Runtime['read'] = (owner, input, descending = false) =>
    existing()?.read(owner, input, descending) ?? { subscriptions: [], events: [], cursor: null, hasMore: false };
  return {
    reports, subscriptions, started, reconcile, read, readQuota: (owner, after) => existing()?.readQuota(owner, after) ?? [],
    cursor: owner => open().attention.cursor(owner),
    validateGroup(owner, choices) {
      const previous = existing()?.attention.read(owner).requests.map(row => row.choice) ?? [];
      const message = groupIssue(previous, choices);
      if (message) throw new OpenChamberControlError(message, 400);
    },
    async execute(owner, action, input) {
      const active = await lead.check(owner);
      if (active) existing()?.retireBatches(owner);
      if (action === 'watch.read') return read(owner, input);
      if (action === 'watch.list') return { subscriptions: subscriptions(owner) };
      const { watchId } = parseInput(selector.safeParse(input));
      const { action: _action, watchId: _id, ...params } = input;
      const config = action === 'watch.start' ? parseInput(configSchema.safeParse(params)) : undefined;
      if (active && config && config.mode !== 'quota') {
        throw new OpenChamberControlError('Leads wake once per assignment. Use lead.wake to change it or wait.start for an alarm.', 400);
      }
      const initial = config?.mode === 'quota' ? readSample(config, await readUsage(config.providerId)) : null;
      if (config && await archiveState(owner) !== 'active') throw new OpenChamberControlError('Watch needs an active session', 409);
      const result = open().replace(owner, watchId, config, initial);
      void reconcile();
      return result;
    },
    registerRoutes(app) {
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
    },
    workChanged(owner, active, ownResult = false) {
      if (stopped) return;
      if (active) { started(owner); return; }
      if (ownResult) existing()?.attention.ownResult(owner);
      reports.check(owner);
    },
    remove(owner, deleted) {
      if (stopped) return;
      held.delete(owner);
      try {
        if (deleted) existing()?.forget(owner);
        else existing()?.archive(owner);
      } catch (error) { console.warn('[watch] could not clear session subscriptions', failure(error) ?? 'unavailable'); }
    },
    wakes: {
      read: owner => existing()?.attention.read(owner) ?? { requests: [], revision: '' },
      change(owner, item, choice, revision) {
        if (!open().attention.change(owner, item, choice, revision)) {
          throw new OpenChamberControlError('Work changed. Read lead.board and retry.', 409);
        }
        void reconcile(owner);
      },
    },
    idle(owner) { if (held.has(owner)) void reconcile(owner); },
    stop() {
      stopped = true;
      clearTimeout(timer);
      store?.close();
      store = undefined;
    },
  };
};
