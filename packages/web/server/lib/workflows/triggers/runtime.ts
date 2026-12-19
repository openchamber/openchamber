import crypto from 'node:crypto';
import { z } from 'zod';

import { OpenChamberControlError } from '../../openchamber-control/error.js';
import { savedFingerprint } from '../saved.js';
import type { createSavedWorkflows } from '../saved.js';
import type { TriggeredStart } from '../contracts.js';
import { WorkflowScriptError, parseWorkflowScript } from '../script.js';
import { MAX_TRIGGERS, isCronTrigger, isEventTrigger, isWebhookTrigger, nextCronFire, webhookTriggerOf } from './meta.js';
import type { CronTrigger, EventTrigger, TriggerArgs, TriggerDetails, TriggerPayload, WorkflowTrigger } from './meta.js';
import { triggerKeyOf } from './store.js';
import type { TriggerEntry, TriggerFire, TriggerStore } from './store.js';

const OWNER_PREFIX = 'wftrigger_';
export const isWorkflowTriggerOwner = (sessionID: string) => sessionID.startsWith(OWNER_PREFIX);
const ownerOf = (key: string, index: number, fingerprint: string) => `${OWNER_PREFIX}${crypto.createHash('sha256').update(`${key}:${index}:${fingerprint}`).digest('hex').slice(0, 24)}`;

const MAX_TIMER_DELAY_MS = 2_147_483_647;
const REARM_DELAY_MS = 1_000;
const RETRY_DELAY_MS = 5 * 60_000;
const WALL_CLOCK_CHECK_MS = 60_000;
const MAX_QUEUED_EVENTS = 5;
export const MAX_QUEUED_WEBHOOK_EVENTS = 20;
const WEBHOOK_ARGS_LIMIT = 3_000_000;

type TriggerApproval = 'off' | 'on' | 'outdated';

export interface TriggerWake {
  description: string;
  metadata: object;
}

const detailsSchema = z.record(z.string(), z.json()).catch({});
const endedSchema = z.object({ outcome: z.literal('ended'), summary: z.string().optional() });

export interface TriggerEvents {
  stopRestored: (owners: Set<string>) => Promise<void>;
  has: (owner: string, source: string) => Promise<boolean>;
  start: (owner: string, input: { directory: string; source: string; args: TriggerArgs }) => Promise<void>;
  stop: (owner: string, source: string) => Promise<void>;
}

export interface WebhookPayloads {
  expand: (payload: TriggerDetails) => Promise<TriggerDetails>;
  release: (payload: TriggerDetails) => Promise<void>;
}

export type WebhookFire =
  | { outcome: 'started'; runId: string }
  | { outcome: 'queued'; waiting: number }
  | { outcome: 'full' | 'off' | 'outdated' | 'disabled' | 'failed'; reason: string };

interface TriggersOptions {
  store: TriggerStore;
  webhookPayloads?: WebhookPayloads;
  webhooksBlocked?: () => boolean;
  webhooksForcedReadOnly?: () => boolean;
  saved: ReturnType<typeof createSavedWorkflows>;
  startRun: (input: TriggeredStart) => Promise<{ runId: string }>;
  openRuns: (key: string) => Promise<number>;
  isEnabled: () => Promise<boolean>;
  startupReady?: () => boolean;
  openCodeReady?: () => boolean;
  events: TriggerEvents;
  now?: () => number;
  timers?: { setTimeout: (callback: () => void, delay: number) => ReturnType<typeof setTimeout>; clearTimeout: (timer: ReturnType<typeof setTimeout>) => void };
}

type EventSlot = { index: number; trigger: EventTrigger; arming?: Promise<void>; retry?: () => void };
type Unresolved = { owners: Set<string>; settled: Promise<void>; settle: () => void };
type Armed = { fingerprint: string; timers: ReturnType<typeof setTimeout>[]; owners: Map<string, EventSlot> };

const failureText = (error: Parameters<typeof String>[0]) => (error instanceof Error ? error.message : String(error));

const isMissingFile = (error: Parameters<typeof String>[0]) => error instanceof OpenChamberControlError && error.statusCode === 404;

class WorkflowUnreadableError extends Error {}

export const createWorkflowTriggers = ({
  store,
  webhookPayloads = { expand: async (payload) => payload, release: async () => undefined },
  webhooksBlocked = () => false,
  webhooksForcedReadOnly = () => false,
  saved,
  startRun,
  openRuns,
  isEnabled,
  startupReady = () => true,
  openCodeReady = () => true,
  events,
  now = Date.now,
  timers = { setTimeout, clearTimeout },
}: TriggersOptions) => {
  const armed = new Map<string, Armed>();
  const eventErrors = new Map<string, string>();
  const firing = new Map<string, Promise<void>>();
  let stopped = false;
  let markReady = () => {};
  const ready = new Promise<void>((resolve) => { markReady = resolve; });

  const unavailable = new Error('OpenCode is not ready');
  const canFire = () => !stopped && startupReady() && openCodeReady();
  const retries = new Map<string, ReturnType<typeof setTimeout>>();
  const unresolved = new Map<string, Unresolved>();

  const ownersOf = (key: string, fingerprint: string) => new Set(Array.from({ length: MAX_TRIGGERS }, (_, index) => ownerOf(key, index, fingerprint)));

  const settle = (key: string) => {
    unresolved.get(key)?.settle();
    unresolved.delete(key);
  };

  const holdWakes = (key: string, fingerprint: string) => {
    settle(key);
    let release = () => {};
    const settled = new Promise<void>((resolve) => { release = resolve; });
    const owners = new Set([...ownersOf(key, fingerprint), ...(armed.get(key)?.owners.keys() ?? [])]);
    unresolved.set(key, { owners, settled, settle: release });
  };

  const retryArming = (entry: TriggerEntry, resumeEvents: boolean, error: Parameters<typeof String>[0]) => {
    console.warn(`[workflow-triggers] could not read ${entry.name} in ${entry.directory}; trying again later:`, failureText(error));
    if (retries.has(entry.key)) return;
    const retry = timers.setTimeout(() => {
      retries.delete(entry.key);
      void store.get(entry.key).then((fresh) => fresh && arm(fresh, resumeEvents)).catch(() => undefined);
    }, RETRY_DELAY_MS);
    retry.unref?.();
    retries.set(entry.key, retry);
  };

  const whenResolved = async (owner: string) => {
    const find = () => [...unresolved.values()].find(({ owners }) => owners.has(owner));
    for (let held = find(); held; held = find()) await held.settled;
  };

  const record = async (entry: TriggerEntry, fire: Omit<TriggerFire, 'at'>) => {
    await store.update(entry, (stored) => { stored.lastFire = { at: now(), ...fire }; }).catch(() => undefined);
  };

  const disarm = (key: string) => {
    const current = armed.get(key);
    if (!current) return;
    armed.delete(key);
    for (const timer of current.timers) timers.clearTimeout(timer);
    for (const [owner, { trigger }] of current.owners) {
      eventErrors.delete(owner);
      void events.stop(owner, trigger.event).catch((error) => console.warn(`[workflow-triggers] could not stop the wait of ${owner}:`, failureText(error)));
    }
  };

  const schedule = (current: Armed, delay: number, callback: () => void) => {
    const timer = timers.setTimeout(() => {
      current.timers.splice(current.timers.indexOf(timer), 1);
      if (!stopped) callback();
    }, Math.max(0, Math.min(delay, MAX_TIMER_DELAY_MS)));
    timer.unref?.();
    current.timers.push(timer);
  };

  const exclusive = <T>(key: string, work: () => Promise<T>) => {
    const next = (firing.get(key) ?? Promise.resolve()).then(work);
    const settled = next.then(() => undefined, () => undefined);
    firing.set(key, settled);
    void settled.then(() => {
      if (firing.get(key) === settled) firing.delete(key);
    });
    return next;
  };

  const serialize = (key: string, work: () => Promise<void>, onError: (error: Parameters<typeof String>[0]) => Promise<void>) => exclusive(key, () => work().catch(onError));

  type Admission = { script: string; fingerprint: string; concurrency: number; open: number };

  const admission = async (entry: TriggerEntry, index: number, expected: string): Promise<Admission | null> => {
    let script: string;
    try {
      script = await saved.read(entry.directory, entry.name);
    } catch (error) {
      const reason = `The saved workflow could not be read: ${failureText(error)}`;
      if (!isMissingFile(error)) {
        if (!canFire()) throw unavailable;
        retryArming(entry, true, error);
        holdWakes(entry.key, expected);
        throw new WorkflowUnreadableError(reason);
      }
      disarm(entry.key);
      await record(entry, { index, outcome: 'failed', reason });
      return null;
    }
    const fingerprint = savedFingerprint(script);
    if (fingerprint !== expected) {
      await record(entry, { index, outcome: 'skipped', reason: 'It came from the previous version of the file' });
      return null;
    }
    if ((await store.get(entry.key))?.approved !== fingerprint) {
      disarm(entry.key);
      await record(entry, { index, outcome: 'skipped', reason: 'The file changed after it was allowed to start on its own, or it was turned off; turn it on again to allow this version' });
      return null;
    }
    if (!await isEnabled()) {
      await record(entry, { index, outcome: 'skipped', reason: 'Workflows are turned off in OpenChamber settings' });
      return null;
    }
    return { script, fingerprint, concurrency: parseWorkflowScript(script).meta.concurrency, open: await openRuns(entry.key) };
  };

  const noteOf = (kind: TriggerPayload['kind'], payload: TriggerDetails) => {
    if (kind === 'cron') return 'Started on its schedule';
    if (kind === 'webhook') return `Started by a ${String(payload.provider)} webhook${payload.event ? ` (${String(payload.event)})` : ''}`;
    return `Started by the event ${String(payload.source)}`;
  };

  const launch = async (entry: TriggerEntry, index: number, payload: TriggerDetails, kind: TriggerPayload['kind'], { script, fingerprint }: Admission) => {
    if ((await store.get(entry.key))?.approved !== fingerprint) {
      await record(entry, { index, outcome: 'skipped', reason: 'It was turned off before the run started' });
      return null;
    }
    if (kind === 'webhook' && webhooksBlocked()) {
      await webhookPayloads.release(payload);
      await record(entry, { index, outcome: 'skipped', reason: 'Enterprise mode does not allow webhooks on this machine' });
      return null;
    }
    const trigger = parseWorkflowScript(script).meta.triggers[index];
    const webhook = kind === 'webhook' && trigger !== undefined && isWebhookTrigger(trigger) ? trigger : null;
    const start: TriggeredStart = {
      directory: entry.directory,
      script,
      args: { trigger: webhook ? await webhookPayloads.expand(payload) : payload },
      trigger: { key: entry.key, index, kind },
      note: noteOf(kind, payload),
      savedName: entry.name,
    };
    if (webhook) {
      start.argsLimit = WEBHOOK_ARGS_LIMIT;
      start.readOnly = webhook.readOnly || webhooksForcedReadOnly();
    }
    if (!canFire()) throw unavailable;
    const started = await startRun(start);
    if (kind === 'webhook') await webhookPayloads.release(payload);
    await record(entry, { index, outcome: 'started', runId: started.runId });
    return started.runId;
  };

  const openText = (open: number, concurrency: number) => `${open} run${open === 1 ? ' is' : 's are'} still open, and meta.concurrency allows ${concurrency}`;

  const enqueue = (entry: TriggerEntry, index: number, payload: TriggerDetails, { open, concurrency, fingerprint }: Admission, id: string) => store.update(entry, (stored) => {
    if (stored.approved !== fingerprint) {
      stored.lastFire = { at: now(), index, outcome: 'skipped', reason: 'It was turned off before the event could wait for a free slot' };
      return;
    }
    stored.queue.push({ id, fingerprint, index, payload, at: now() });
    const events = stored.queue.filter((item) => item.payload.kind !== 'webhook');
    const dropped = events.length > MAX_QUEUED_EVENTS ? events[0] : undefined;
    if (dropped) stored.queue = stored.queue.filter((item) => item !== dropped);
    stored.lastFire = dropped
      ? { at: now(), index, outcome: 'skipped', reason: `${MAX_QUEUED_EVENTS} events already waited, so the oldest one, from ${new Date(dropped.at).toISOString()}, was dropped` }
      : { at: now(), index, outcome: 'queued', reason: `${openText(open, concurrency)}; it starts when a run ends (${stored.queue.length} waiting)` };
  }).then(() => undefined, () => undefined);

  const fire = (entry: TriggerEntry, index: number, payload: TriggerPayload, occurrence: string, expected: string) => exclusive(entry.key, async () => {
    if (!canFire()) throw unavailable;
    const slot = `${entry.key}:${index}`;
    if (!await store.claim(slot, occurrence)) return;
    try {
      const admitted = await admission(entry, index, expected);
      if (!admitted) return;
      if (admitted.open < admitted.concurrency) await launch(entry, index, payload, payload.kind, admitted);
      else if (payload.kind === 'event') await enqueue(entry, index, payload, admitted, occurrence);
      else await record(entry, { index, outcome: 'skipped', reason: openText(admitted.open, admitted.concurrency) });
    } catch (error) {
      if (error === unavailable || error instanceof WorkflowUnreadableError) await store.unclaim(slot, occurrence);
      throw error;
    }
  }).catch((error) => {
    const retryable = error === unavailable || error instanceof WorkflowUnreadableError;
    if (retryable && payload.kind === 'event') throw error;
    if (error === unavailable) return undefined;
    return record(entry, { index, outcome: 'failed', reason: failureText(error) });
  });

  const drain = (key: string) => serialize(key, async () => {
    while (canFire()) {
      const entry = await store.get(key);
      const [first] = entry?.queue ?? [];
      if (!entry || !first) return;
      const remove = () => store.update(entry, (stored) => {
        stored.queue = stored.queue.filter((item) => item.id !== first.id || item.at !== first.at);
      });
      if (first.fingerprint !== entry.approved) {
        await remove();
        if (first.payload.kind === 'webhook') await webhookPayloads.release(first.payload);
        await record(entry, { index: first.index, outcome: 'skipped', reason: 'The workflow changed or was turned off after this event started waiting' });
        continue;
      }
      const admitted = await admission(entry, first.index, first.fingerprint);
      if (!canFire()) return;
      if (admitted && admitted.open >= admitted.concurrency) return;
      const kind = first.payload.kind === 'webhook' ? 'webhook' : 'event';
      const occurrence = `${first.id}@${first.at}`;
      if (admitted && await store.claim(`${key}:queue`, occurrence)) {
        await launch(entry, first.index, first.payload, kind, admitted).catch(async (error) => {
          await store.unclaim(`${key}:queue`, occurrence);
          throw error;
        });
      }
      else if (kind === 'webhook') await webhookPayloads.release(first.payload);
      await remove();
    }
  }, async (error) => {
    if (error !== unavailable && !(error instanceof WorkflowUnreadableError)) console.warn(`[workflow-triggers] could not start a waiting event of ${key}:`, failureText(error));
  });

  const fireWebhook = (key: string, payload: TriggerDetails, verifiedFingerprint: string): Promise<WebhookFire> => exclusive(key, async (): Promise<WebhookFire> => {
    if (!canFire()) return { outcome: 'failed', reason: unavailable.message };
    const entry = await store.get(key);
    if (!entry?.approved) return { outcome: 'off', reason: 'The workflow is turned off in the Workflows panel' };
    let script: string;
    try {
      script = await saved.read(entry.directory, entry.name);
    } catch (error) {
      return { outcome: 'failed', reason: `The saved workflow could not be read: ${failureText(error)}` };
    }
    const fingerprint = savedFingerprint(script);
    const found = webhookTriggerOf(parseWorkflowScript(script).meta.triggers);
    if (fingerprint !== entry.approved || fingerprint !== verifiedFingerprint || !found) {
      await record(entry, { index: found?.index ?? 0, outcome: 'skipped', reason: 'A webhook arrived after the file changed; turn it on again to allow this version' });
      return { outcome: 'outdated', reason: 'The workflow file changed after it was turned on' };
    }
    const admitted = await admission(entry, found.index, fingerprint);
    if (!canFire()) return { outcome: 'failed', reason: unavailable.message };
    if (!admitted) {
      return await isEnabled()
        ? { outcome: 'outdated', reason: 'The workflow file changed after it was turned on' }
        : { outcome: 'disabled', reason: 'Workflows are turned off in OpenChamber settings' };
    }
    if (admitted.open < admitted.concurrency) {
      const runId = await launch(entry, found.index, payload, 'webhook', admitted);
      return runId ? { outcome: 'started', runId } : { outcome: 'off', reason: 'It was turned off before the run started' };
    }
    const waiting = entry.queue.filter((item) => item.payload.kind === 'webhook').length;
    if (waiting >= MAX_QUEUED_WEBHOOK_EVENTS) {
      return { outcome: 'full', reason: `${MAX_QUEUED_WEBHOOK_EVENTS} webhook events already wait for a free slot` };
    }
    const id = String(payload.deliveryKey);
    const after = await store.update(entry, (stored) => {
      if (stored.approved !== fingerprint) return;
      stored.queue.push({ id, fingerprint, index: found.index, payload, at: now() });
      stored.lastFire = { at: now(), index: found.index, outcome: 'queued', reason: `${openText(admitted.open, admitted.concurrency)}; it starts when a run ends (${waiting + 1} waiting)` };
    });
    return after.queue.some((item) => item.id === id && item.payload.kind === 'webhook') ? { outcome: 'queued', waiting: waiting + 1 } : { outcome: 'off', reason: 'It was turned off before the event could wait' };
  });

  const armCron = (entry: TriggerEntry, current: Armed, index: number, trigger: CronTrigger, from = now()) => {
    const due = nextCronFire(trigger, from);
    if (due === null) return;
    schedule(current, Math.min(due - now(), WALL_CLOCK_CHECK_MS), () => {
      if (armed.get(entry.key) !== current) return;
      if (now() < due) return armCron(entry, current, index, trigger, from);
      void fire(entry, index, { kind: 'cron', cron: trigger.cron, timezone: trigger.timezone ?? null, scheduledFor: new Date(due).toISOString() }, String(due), current.fingerprint);
      armCron(entry, current, index, trigger, due + 1_000);
    });
  };

  const startEvent = async (entry: TriggerEntry, current: Armed, owner: string, slot: EventSlot) => {
    try {
      const exists = await events.has(owner, slot.trigger.event);
      if (!canFire() || armed.get(entry.key) !== current) return;
      if (!exists) {
        await events.start(owner, { directory: entry.directory, source: slot.trigger.event, args: slot.trigger.args });
      }
      if (armed.get(entry.key) === current) eventErrors.delete(owner);
    } catch (error) {
      if (!canFire() || armed.get(entry.key) !== current) return;
      eventErrors.set(owner, failureText(error));
      const retry = () => {
        if (slot.retry === retry) void armEvent(entry, current, owner);
      };
      slot.retry = retry;
      schedule(current, RETRY_DELAY_MS, retry);
    }
  };

  const armEvent = async (entry: TriggerEntry, current: Armed, owner: string) => {
    const slot = current.owners.get(owner);
    if (!slot || !canFire() || armed.get(entry.key) !== current) return;
    if (slot.arming) return slot.arming;
    delete slot.retry;
    slot.arming = startEvent(entry, current, owner, slot).finally(() => { delete slot.arming; });
    return slot.arming;
  };

  const armNow = async (entry: TriggerEntry, resumeEvents: boolean) => {
    const pendingRetry = retries.get(entry.key);
    if (pendingRetry) timers.clearTimeout(pendingRetry);
    retries.delete(entry.key);
    if (stopped || !entry.approved) {
      settle(entry.key);
      return disarm(entry.key);
    }
    if (!canFire()) return;
    let script;
    try {
      script = await saved.read(entry.directory, entry.name);
    } catch (error) {
      if (!canFire()) return;
      retryArming(entry, resumeEvents, error);
      if (!isMissingFile(error)) return holdWakes(entry.key, entry.approved);
    }
    if (!canFire()) return;
    if (unresolved.has(entry.key)) void drain(entry.key);
    settle(entry.key);
    if (script === undefined || savedFingerprint(script) !== entry.approved) {
      const current = armed.has(entry.key);
      disarm(entry.key);
      if (!current && resumeEvents) await events.stopRestored(ownersOf(entry.key, entry.approved));
      return undefined;
    }
    const fingerprint = entry.approved;
    const previous = armed.get(entry.key);
    if (previous?.fingerprint === fingerprint) {
      if (resumeEvents) await Promise.all([...previous.owners.keys()].map((owner) => armEvent(entry, previous, owner)));
      return;
    }
    disarm(entry.key);
    const { triggers } = parseWorkflowScript(script).meta;
    const current: Armed = { fingerprint, timers: [], owners: new Map() };
    armed.set(entry.key, current);
    triggers.forEach((trigger, index) => {
      if (isCronTrigger(trigger)) armCron(entry, current, index, trigger);
      else if (isEventTrigger(trigger)) current.owners.set(ownerOf(entry.key, index, fingerprint), { index, trigger });
    });
    await Promise.all([...current.owners.keys()].map((owner) => armEvent(entry, current, owner)));
    return undefined;
  };

  const arming = new Map<string, Promise<void>>();
  function arm(entry: TriggerEntry, resumeEvents = false) {
    const next = (arming.get(entry.key) ?? Promise.resolve()).then(() => armNow(entry, resumeEvents));
    arming.set(entry.key, next.catch(() => undefined));
    return next;
  }

  const receiveWake = async (owner: string, wake: TriggerWake, deliveryKey: string): Promise<boolean> => {
    if (!isWorkflowTriggerOwner(owner)) return false;
    await ready;
    await whenResolved(owner);
    if (stopped) throw new Error('Workflow triggers are shutting down');
    if (!canFire()) throw unavailable;
    for (const [key, current] of armed) {
      const slot = current.owners.get(owner);
      if (!slot) continue;
      const entry = await store.get(key);
      if (!entry) return true;
      const ended = endedSchema.safeParse(wake.metadata);
      if (ended.success) {
        await record(entry, { index: slot.index, outcome: 'failed', reason: `The wait ended: ${ended.data.summary ?? wake.description}` });
      } else {
        const details = detailsSchema.parse(JSON.parse(JSON.stringify(wake.metadata)));
        delete details.source;
        try {
          await fire(entry, slot.index, { ...details, kind: 'event', source: slot.trigger.event, args: slot.trigger.args, description: wake.description }, deliveryKey, current.fingerprint);
        } catch (error) {
          if (error instanceof WorkflowUnreadableError) return receiveWake(owner, wake, deliveryKey);
          throw error;
        }
      }
      schedule(current, REARM_DELAY_MS, () => void armEvent(entry, current, owner));
      return true;
    }
    return true;
  };

  const receiveCompletion = async (owner: string) => {
    if (!isWorkflowTriggerOwner(owner)) return;
    await ready;
    for (const [key, current] of armed) {
      if (!current.owners.has(owner)) continue;
      await serialize(key, async () => {
        if (armed.get(key) !== current) return;
        const entry = await store.get(key);
        if (entry?.approved === current.fingerprint) await armEvent(entry, current, owner);
      }, async (error) => {
        if (armed.get(key) !== current) return;
        eventErrors.set(owner, failureText(error));
        schedule(current, RETRY_DELAY_MS, () => void receiveCompletion(owner));
      });
      return;
    }
  };

  const approvalOf = (entry: TriggerEntry | null, script: string): TriggerApproval => {
    if (!entry?.approved) return 'off';
    return entry.approved === savedFingerprint(script) ? 'on' : 'outdated';
  };

  const describe = async (directory: string) => {
    const described = [];
    for (const file of await saved.list(directory)) {
      if (!('parsed' in file)) continue;
      const key = triggerKeyOf(directory, file.name);
      const entry = await store.get(key);
      const approval = approvalOf(entry, file.script);
      if (entry) await arm(entry);
      const triggers = file.parsed.meta.triggers.map((trigger, index) => ({
        ...trigger,
        nextFireAt: approval === 'on' && isCronTrigger(trigger) ? nextCronFire(trigger, now()) : null,
        error: approval === 'on' && entry?.approved && isEventTrigger(trigger) ? eventErrors.get(ownerOf(key, index, entry.approved)) ?? null : null,
      }));
      described.push({ name: file.name, approval, fingerprint: savedFingerprint(file.script), triggers, lastFire: entry?.lastFire ?? null, queued: entry?.queue.length ?? 0 });
    }
    return described;
  };

  const setEnabled = async ({ directory, name, enabled, fingerprint }: { directory: string; name: string; enabled: boolean; fingerprint?: string | undefined }) => {
    const key = triggerKeyOf(directory, name);
    let approved: string | null = null;
    if (enabled) {
      const script = await saved.read(directory, name);
      approved = savedFingerprint(script);
      if (approved !== fingerprint) throw new OpenChamberControlError(`${name} changed since it was listed; look at it again before you turn it on`, 409);
      let triggers: WorkflowTrigger[];
      try {
        ({ triggers } = parseWorkflowScript(script).meta);
      } catch (error) {
        if (error instanceof WorkflowScriptError) throw new OpenChamberControlError(error.message, 400);
        throw error;
      }
      if (triggers.length === 0) throw new OpenChamberControlError(`${name} has no meta.triggers, so it has nothing to start it`, 400);
    }
    const dropped: TriggerDetails[] = [];
    const entry = await exclusive(key, () => store.update({ key, directory, name, approved: null, queue: [] }, (stored) => {
      if (!approved) dropped.push(...stored.queue.filter((item) => item.payload.kind === 'webhook').map((item) => item.payload));
      stored.approved = approved;
      if (!approved) stored.queue = [];
    }));
    if (!approved) await Promise.all(dropped.map((payload) => webhookPayloads.release(payload)));
    await arm(entry);
    return { name, approval: enabled ? 'on' : 'off' };
  };

  const start = async () => {
    try {
      for (const entry of await store.list()) {
        await arm(entry, true).catch((error) => console.warn(`[workflow-triggers] could not arm ${entry.name} in ${entry.directory}:`, failureText(error)));
      }
    } finally {
      markReady();
    }
  };

  const drainAll = async () => {
    for (const entry of await store.list()) if (entry.queue.length > 0) void drain(entry.key);
  };

  const stop = () => {
    stopped = true;
    markReady();
    for (const retry of retries.values()) timers.clearTimeout(retry);
    for (const key of unresolved.keys()) settle(key);
    for (const current of armed.values()) for (const timer of current.timers) timers.clearTimeout(timer);
    armed.clear();
  };

  return { start, stop, describe, setEnabled, receiveWake, receiveCompletion, fireWebhook, drain, drainAll, flush: async () => { await Promise.all(firing.values()); } };
};
