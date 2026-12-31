import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { createMessageId } from '../dispatch-results/message.js';
import { readDispatchOutcome, withOlderRecords } from '../dispatch-results/turns.js';
import { createHubSubscription } from '../event-stream/hub-subscription.js';
import { createSessionActivityProbe } from '../opencode/session-activity.js';
import { createOpenCodeRequest } from '../opencode/session-request.js';
import { formatSyntheticConflictWarning, sendSyntheticWithConflictRecovery } from '../opencode/synthetic-conflict.js';
import { hasProperties, isInteger } from '../shared/object-guards.js';
import type * as API from '../../../contracts/lib/auto-review/runtime.js';
export type * from '../../../contracts/lib/auto-review/runtime.js';

export const MAX_ROUNDS = 5;
export const FINAL_MARKER_CLEAN = 'FINAL_REVIEW_STATUS: no_remaining_findings';
export const FINAL_MARKER_DISPUTED = 'FINAL_REVIEW_STATUS: disputed';
const DISPUTE_HEADING = 'Disputed findings:';
export const LOOP_RULES = `This review is part of an automatic review loop. End your response with one of these exact final lines when it applies:
${FINAL_MARKER_CLEAN}
when no blocker or non-blocker finding remains open. Nits never keep the loop going: list them if useful and still end with that line.
${FINAL_MARKER_DISPUTED}
when every finding still open is one the implementer declined, you already answered that decline once, and you still disagree. The user decides those, and reads only this part: just above that line, write a line "${DISPUTE_HEADING}" and then, for each such finding, the implementer's position and yours in two or three plain lines each.
While a blocker or non-blocker remains open for any other reason, leave the final line out.`;

const PAGE = 50;
const TIMEOUT_MS = 15_000;
const session = z.string().regex(/^[A-Za-z0-9_-]{4,128}$/);
const message = z.string().regex(/^msg_[A-Za-z0-9]{8,64}$/);
const prompt = z.string().max(100_000);
const time = z.number().finite().nonnegative();
const filled = z.string().min(1);
const prompts = z.object({ reviewStart: prompt, reviewRules: prompt, feedbackToImplementer: prompt, responseToReviewer: prompt });
const inputSchema = z.object({
  originalSessionID: session, reviewSessionID: session, directory: z.string().trim().min(1),
  handoff: z.object({ text: prompt.min(1), instructions: prompt }).optional(), prompts,
});
const sendSchema = z.object({
  sessionID: session, text: z.string(), context: z.array(z.string()), messageID: message.optional(),
  contextIDs: z.array(message).optional(), afterIdleID: filled.nullable().optional(), settle: z.literal('clean').optional(),
});
const runSchema = z.object({
  originalSessionID: session, reviewSessionID: session, directory: filled,
  status: z.enum(['running', 'clean', 'disputed', 'limit', 'failed', 'stopped']), step: z.enum(['handoff', 'review', 'implement']),
  round: z.number().int().nonnegative(), prompts, send: sendSchema.nullable(),
  awaiting: z.object({ sessionID: session, afterIdleID: filled.nullable() }).nullable(),
  error: z.string().optional(), dispute: z.string().optional(), startedAt: time, updatedAt: time,
});
const identitySchema = runSchema.pick({ originalSessionID: true, reviewSessionID: true, directory: true });
const fileSchema = z.object({ revision: z.number().int().nonnegative().optional(), runs: z.array(z.unknown()) });
const pageSchema = z.object({
  data: z.array(z.unknown()), cursor: z.object({ next: z.string().nullish() }).optional().catch(undefined),
});
const recordSchema = z.object({ revert: z.object({}).nullish() });

type Run = z.infer<typeof runSchema>;
type Send = z.infer<typeof sendSchema>;
type Runs = Map<string, Run>;
type Ended = Exclude<Run['status'], 'running'>;
type Outcome = NonNullable<ReturnType<typeof readDispatchOutcome>>;
type Read = { kind: 'running' | 'subagents' | 'deleted' } | { kind: 'idle'; records: unknown[] };
type Payload = Parameters<ReturnType<typeof API.createAutoReviewRuntime>['processPayload']>[0];

const verdict = binding<(text: string, clean: string, disputed: string) => ReturnType<typeof API.readReviewVerdict>>('autoReview.verdict');
const dispute = binding<(feedback: string, heading: string) => string>('autoReview.dispute');
const visible = binding<(run: Run, rounds: number) => API.PublicRun>('autoReview.public');
const lost = binding<(identity: z.infer<typeof identitySchema>, at: number) => Run>('autoReview.lost');
const create = binding<(input: z.infer<typeof inputSchema>, rules: string, now: () => number) => Run>('autoReview.create');
const trim = binding<(runs: Runs, limit: number) => void>('autoReview.trim');
const speaks = binding<(runs: Runs, id: string, endedAt: number) => boolean>('autoReview.speaks');
const concerns = binding<(runs: Runs, payload: Payload) => { action: 'remove' | 'check' | 'idle' | 'busy'; ids: string[] } | null>('autoReview.event');
const step = binding<(run: Run, outcome: Outcome, rules: string, rounds: number, now: () => number,
  verdict: typeof API.readReviewVerdict, dispute: typeof API.readDisputeSummary) => { status: Ended; error?: string } | null>('autoReview.reply');
const finish = binding<(run: Run, status: Ended, error: string | undefined, now: () => number) => void>('autoReview.settle');
const sendFailure = binding<(run: Run, count: number, missing: boolean, reason: string) => string | undefined>('autoReview.sendFailure');
const gone = binding<(run: Run, id: string) => string>('autoReview.gone');
const backoff = binding<(failures: number) => number>('autoReview.delay');
const newestIdle = binding<(records: unknown[]) => string | null>('autoReview.idle');

export const readReviewVerdict: typeof API.readReviewVerdict = text => verdict(text, FINAL_MARKER_CLEAN, FINAL_MARKER_DISPUTED);
export const readDisputeSummary: typeof API.readDisputeSummary = feedback => dispute(feedback, DISPUTE_HEADING);

const property = (cause: unknown, key: 'message' | 'status' | 'code') => hasProperties(cause) ? cause[key] : undefined;
const reason = (cause: unknown) => property(cause, 'message') ?? cause;
const failWith = (text: string, status: number) => Object.assign(new Error(text), { status });

export const createAutoReviewRuntime: typeof API.createAutoReviewRuntime = ({
  globalEventHub, buildOpenCodeUrl, getOpenCodeAuthHeaders, knownWalkLink, sessionKnowledgeRuntime = null, broadcastUiEvent,
  onRunSettled, onRunEnded = null, routeSend = null, dataDir, fetchImpl = fetch, now = Date.now, quietMs = 500,
  retryDelayMs = backoff, subagentRecheckMs = 5000, settleRecheckMs = 2000,
}) => {
  const path = join(dataDir, 'auto-review.json');
  const runs: Runs = new Map();
  const timers = new Map<string, NodeJS.Timeout>();
  const ticking = new Set<string>();
  const inFlight = new Set<Promise<void>>();
  const reads = new Map<string, number>();
  const sends = new Map<string, number>();
  const settles = new Map<string, number>();
  const rotated = new WeakMap<Send, Set<string>>();
  const hub = createHubSubscription();
  const request = createOpenCodeRequest({ buildOpenCodeUrl, getOpenCodeAuthHeaders, fetchImpl, timeoutMs: TIMEOUT_MS });
  const probe = createSessionActivityProbe({
    buildOpenCodeUrl, getOpenCodeAuthHeaders, timeoutMs: TIMEOUT_MS, fetchImpl, signal: undefined, knownWalkLink,
  });
  let revision = 0;
  let loading: Promise<void> | undefined;
  let writes = Promise.resolve();
  let stopped = false;
  let restored = false;
  let markRestored = () => {};
  const startupLoad = new Promise<void>(resolve => { markRestored = resolve; });
  const connected = () => globalEventHub.isConnected?.() ?? true;
  const isRunning = (id: string) => runs.get(id)?.status === 'running';
  const current = (run: Run) => runs.get(run.originalSessionID) === run && run.status === 'running';
  const publicRun = (run: Run) => visible(run, MAX_ROUNDS);

  async function readSaved(): Promise<{ runs: Run[]; revision: number }> {
    let raw;
    try { raw = await fs.readFile(path, 'utf8'); } catch (error) {
      if (property(error, 'code') === 'ENOENT') return { runs: [], revision: 0 };
      throw error;
    }
    let saved;
    let why = 'not an auto-review file';
    try { saved = fileSchema.safeParse(JSON.parse(raw)).data; }
    catch (error) { why = error instanceof Error ? error.message : String(error); }
    if (!saved) {
      const backup = `${path}.corrupt-${now()}`;
      await fs.rename(path, backup).catch(() => undefined);
      console.warn(`[auto-review] file was unreadable and moved to ${backup}: ${why}`);
      return { runs: [], revision: 0 };
    }
    const rows = saved.runs.flatMap(value => {
      const run = runSchema.safeParse(value).data;
      if (run) return [run];
      const identity = identitySchema.safeParse(value).data;
      return identity ? [lost(identity, now())] : [];
    });
    return { runs: rows, revision: saved.revision ?? 0 };
  }
  const load = () => loading ??= readSaved().then(saved => {
    for (const run of saved.runs) if (!runs.has(run.originalSessionID)) runs.set(run.originalSessionID, run);
    revision = Math.max(revision, saved.revision, now());
  }).catch(error => { loading = undefined; throw error; });

  function persist() {
    const payload = JSON.stringify({ version: 1, revision, runs: [...runs.values()] });
    const write = writes.then(async () => {
      await fs.mkdir(dataDir, { recursive: true });
      const temporary = `${path}.${process.pid}.tmp`;
      await fs.writeFile(temporary, payload, { encoding: 'utf8', mode: 0o600 });
      await fs.rename(temporary, path);
    });
    writes = write.catch(error => console.warn('[auto-review] failed to persist runs:', reason(error)));
    return write;
  }
  function commit(originalSessionID: string, directory: string) {
    revision++;
    const run = runs.get(originalSessionID);
    broadcastUiEvent?.({
      type: 'openchamber:auto-review.updated',
      properties: { revision, originalSessionID, directory, run: run ? publicRun(run) : null },
    });
    return persist();
  }
  function disarm(id: string) {
    clearTimeout(timers.get(id));
    timers.delete(id);
  }
  function forget(id: string) {
    disarm(id);
    for (const counts of [reads, sends, settles]) counts.delete(id);
  }
  function arm(id: string, delay = quietMs) {
    if (stopped || !isRunning(id) || !connected()) return;
    disarm(id);
    const timer = setTimeout(() => {
      timers.delete(id);
      const work = tick(id).catch(error => console.warn('[auto-review] tick failed:', reason(error)))
        .finally(() => inFlight.delete(work));
      inFlight.add(work);
    }, Math.max(0, delay));
    timer.unref?.();
    timers.set(id, timer);
  }
  function count(counts: Map<string, number>, id: string) {
    const next = (counts.get(id) ?? 0) + 1;
    counts.set(id, next);
    return next;
  }
  const released = (id: string) => void Promise.resolve().then(() => onRunSettled?.(id)).catch(() => undefined);

  async function settle(run: Run, status: Ended, error?: string) {
    const id = run.originalSessionID;
    finish(run, status, error, now);
    forget(id);
    await commit(id, run.directory);
    released(id);
    if (status !== 'stopped') {
      const ended = { sessionId: id, directory: run.directory, status, error: run.error };
      void Promise.resolve().then(() => onRunEnded?.(ended)).catch(() => undefined);
    }
    console.log(`[auto-review] review of ${id} ended: ${status}${error ? ` (${error})` : ''}`);
  }

  async function readSession(id: string, baselines: (string | null)[]): Promise<Read | null> {
    const statuses = await probe.fetchActiveSessionStatuses();
    if (!statuses) return null;
    if (statuses[id]) return { kind: 'running' };
    const children = await probe.hasWorkingChildren(id, statuses);
    if (children === null) return null;
    if (children) return { kind: 'subagents' };
    const page = async (from: Record<string, string>) => pageSchema.safeParse(
      await request(`/api/session/${encodeURIComponent(id)}/message`, { query: { limit: String(PAGE), ...from } }),
    ).data ?? null;
    try {
      const newest = await page({ order: 'desc' });
      const records = newest && await withOlderRecords(newest, PAGE, baselines, cursor => page({ cursor }));
      return records && { kind: 'idle', records };
    } catch (error) {
      return property(error, 'status') === 404 ? { kind: 'deleted' } : null;
    }
  }

  async function commitRevert(id: string) {
    const route = `/api/session/${encodeURIComponent(id)}`;
    const row = recordSchema.safeParse(await request(route)).data;
    if (!row) throw new Error(`OpenCode returned no record for session ${id}`);
    if (row.revert) await request(`${route}/revert/commit`, { method: 'POST' });
  }

  function admit(run: Run, send: Send, route: 'synthetic' | 'prompt', body: { text: string; resume?: false }, id: string,
    slot: { read(): string | undefined; write(id: string): void }, index = -1) {
    const slots = rotated.get(send) ?? new Set<string>();
    rotated.set(send, slots);
    const key = `${route}:${index}`;
    const isCurrent = () => current(run) && run.send === send;
    return sendSyntheticWithConflictRecovery(id, {
      now, isCurrent,
      async send(messageID) {
        await request(`/api/session/${encodeURIComponent(send.sessionID)}/${route}`, { method: 'POST', body: { id: messageID, ...body } });
      },
      rotateId: slots.has(key) ? undefined : async conflicting => {
        if (!isCurrent() || slot.read() !== conflicting) return null;
        const next = createMessageId(now());
        slot.write(next);
        try { await persist(); } catch (error) {
          if (slot.read() === next) slot.write(conflicting);
          throw error;
        }
        if (!isCurrent()) return null;
        slots.add(key);
        return next;
      },
      onConflict: event => console.warn(formatSyntheticConflictWarning('auto-review',
        { sessionID: send.sessionID, entityId: run.originalSessionID }, event)),
    });
  }

  async function deliver(run: Run, send: Send, records: unknown[]) {
    if (!send.messageID) {
      const at = now();
      send.afterIdleID = newestIdle(records);
      send.contextIDs = send.context.map((_, index) => createMessageId(at + index));
      send.messageID = createMessageId(at + send.context.length);
      await persist();
    }
    if (routeSend) await routeSend({ sessionId: send.sessionID, directory: run.directory, text: send.text });
    if (sessionKnowledgeRuntime) await sessionKnowledgeRuntime.sync(send.sessionID, run.directory);
    const context = send.context.flatMap((text, index) => {
      if (!text.trim()) return [];
      const id = send.contextIDs?.[index];
      if (!id) throw new TypeError(`Cannot read properties of undefined (reading '${index}')`);
      return [{ id, text, index }];
    });
    if (context.length) await commitRevert(send.sessionID);
    for (const { id, text, index } of context) {
      const outcome = await admit(run, send, 'synthetic', { text, resume: false }, id, {
        read: () => send.contextIDs?.[index],
        write: next => { if (send.contextIDs) send.contextIDs[index] = next; },
      }, index);
      if (outcome === 'aborted') return;
    }
    const outcome = await admit(run, send, 'prompt', { text: send.text }, send.messageID, {
      read: () => send.messageID, write: next => { send.messageID = next; },
    });
    if (outcome === 'aborted' || !current(run)) return;
    sends.delete(run.originalSessionID);
    if (send.settle) return settle(run, send.settle);
    run.awaiting = { sessionID: send.sessionID, afterIdleID: send.afterIdleID ?? null };
    run.send = null;
    run.updatedAt = now();
    await commit(run.originalSessionID, run.directory);
  }

  async function advance(run: Run, id: string) {
    const watched = run.send ?? run.awaiting;
    if (!watched) return;
    const state = await readSession(watched.sessionID, run.send || !run.awaiting ? [] : [run.awaiting.afterIdleID]);
    if (!current(run)) return;
    if (!state) return arm(id, retryDelayMs(count(reads, id)));
    reads.delete(id);
    if (state.kind === 'deleted') return settle(run, 'failed', gone(run, watched.sessionID));
    if (state.kind === 'subagents') return arm(id, subagentRecheckMs);
    if (state.kind !== 'idle') return;
    if (run.send) {
      try { await deliver(run, run.send, state.records); } catch (error) {
        if (!current(run)) return;
        const attempt = count(sends, id);
        console.warn(`[auto-review] sending to ${watched.sessionID} failed (attempt ${attempt}):`, reason(error));
        const ended = sendFailure(run, attempt, property(error, 'status') === 404, String(reason(error)));
        return ended ? settle(run, 'failed', ended) : arm(id, retryDelayMs(attempt));
      }
      return arm(id);
    }
    if (!run.awaiting) return;
    const outcome = readDispatchOutcome(state.records, 0, run.awaiting.afterIdleID, { withText: true });
    if (!outcome) {
      const spent = settles.get(id) ?? 0;
      if (spent < 3) {
        settles.set(id, spent + 1);
        arm(id, settleRecheckMs);
      }
      return;
    }
    settles.delete(id);
    const end = step(run, outcome, LOOP_RULES, MAX_ROUNDS, now, readReviewVerdict, readDisputeSummary);
    if (end) return settle(run, end.status, end.error);
    await commit(id, run.directory);
    arm(id, 0);
  }
  async function tick(id: string): Promise<void> {
    const run = runs.get(id);
    if (stopped || !connected() || run?.status !== 'running') return;
    if (ticking.has(id)) return arm(id);
    ticking.add(id);
    try { await advance(run, id); } finally { ticking.delete(id); }
  }

  function reconcile(reset: boolean) {
    if (stopped || !connected()) return;
    for (const [id, run] of runs) {
      if (run.status !== 'running') continue;
      const failed = reset && [reads.delete(id), sends.delete(id)].includes(true);
      if (failed || !timers.has(id)) arm(id);
    }
  }

  async function removeRun(value: string) {
    const id = session.safeParse(value).data;
    if (!id) throw new TypeError('originalSessionID is invalid');
    await load();
    const run = runs.get(id);
    if (run) {
      const live = run.status === 'running';
      runs.delete(id);
      forget(id);
      await commit(id, run.directory);
      if (live) released(id);
    }
    return { revision, run: null };
  }
  function processPayload(payload: Payload) {
    const found = stopped ? null : concerns(runs, payload);
    for (const id of found?.ids ?? []) {
      if (found?.action === 'remove') void removeRun(id).catch(() => undefined);
      else if (found?.action === 'check') arm(id, 0);
      else if (found?.action === 'busy') disarm(id);
      else {
        settles.delete(id);
        arm(id);
      }
    }
  }

  return {
    load, isRunning, removeRun, startupLoad, processPayload,
    snapshot: () => ({ revision, runs: Array.from(runs.values(), publicRun) }),
    async startRun(input) {
      const parsed = inputSchema.safeParse(input);
      if (!parsed.success) throw new TypeError(`invalid auto-review run: ${parsed.error.issues[0]?.message ?? 'bad input'}`);
      const { originalSessionID: id, reviewSessionID, directory } = parsed.data;
      if (id === reviewSessionID) throw new TypeError('a session cannot review itself');
      await load();
      if (isRunning(id)) throw failWith('an auto-review is already running for this session', 409);
      const run = create(parsed.data, LOOP_RULES, now);
      runs.set(id, run);
      trim(runs, 100);
      forget(id);
      try { await commit(id, directory); } catch (error) {
        runs.delete(id);
        await commit(id, directory).catch(() => undefined);
        throw error;
      }
      arm(id, 0);
      return { revision, run: publicRun(run) };
    },
    speaksFor: (id, endedAt) => speaks(runs, id, endedAt),
    holdsDelivery: id => !restored || isRunning(id),
    hasLiveWork: () => inFlight.size > 0 || [...runs.values()].some(run => run.status === 'running'),
    start() {
      const detach = hub.attach(globalEventHub, { onPayload: processPayload, onConnect: () => reconcile(true) });
      void load().then(() => {
        const live = [...runs.values()].filter(run => run.status === 'running').length;
        if (live) console.log(`[auto-review] resuming ${live} running review(s)`);
        reconcile(false);
      }).catch(error => console.warn('[auto-review] failed to load runs:', reason(error))).finally(() => {
        restored = true;
        markRestored();
      });
      return detach;
    },
    stop() {
      stopped = true;
      hub.stop();
      for (const id of timers.keys()) disarm(id);
    },
    async flush() {
      while (inFlight.size) await Promise.all(inFlight);
      await writes;
    },
  };
};

export const registerAutoReviewRoutes: typeof API.registerAutoReviewRoutes = (app, runtime) => {
  type Response = Parameters<Parameters<API.AutoReviewRoutes['get']>[1]>[1];
  async function reply(response: Response, fallback: string, work: () => Promise<Parameters<Response['json']>[0]>) {
    try { response.json(await work()); } catch (error) {
      const status = property(error, 'status');
      const code = error instanceof TypeError ? 400 : isInteger(status) ? status : 500;
      response.status(code).json({ error: property(error, 'message') ?? fallback });
    }
  }
  app.get('/api/auto-review', (_request, response) => reply(response, 'Failed to load auto-reviews', async () => {
    await runtime.load();
    return runtime.snapshot();
  }));
  app.post('/api/auto-review/runs', (request, response) =>
    reply(response, 'Failed to start the auto-review', () => runtime.startRun(request.body)));
  app.delete('/api/auto-review/runs/:originalSessionID', (request, response) =>
    reply(response, 'Failed to stop the auto-review', () => runtime.removeRun(request.params.originalSessionID)));
};
