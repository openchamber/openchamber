import fs from 'node:fs';
import path from 'node:path';
import { OpenCode } from '@opencode/client';
import { z } from 'zod';
import { binding } from '../../native.js';
import { readMergedSettingsSync } from '../settings/settings-files.js';
import { openChamberDataDir } from '../shared/data-dir.js';
import { sessionParentId } from '../session-lineage.js';
import { loadAssistContext, newestContentId } from '../session-assist/context.js';
import { publishedAnswer, replyTurn } from '../session-lead/reply-turn.js';
import { markdownToPlainText } from '../notifications/plainText.js';
import { turnsToHistory, excerptHead, excerptHeadTail } from '../routing/history.js';
import { buildTurnEndRequest, decideAssist, decideReviewReady, decideWaitingOnYou, decideWrapUp } from './questions.js';
import { clearSuggestionPatch, dropWaitingSignPatch, offerReviewPatch, openPatch, readWaitingSign, readWork,
  renewWaitingSignPatch, suggestDonePatch, waitingOnYouPatch } from './state.js';
import { createWorkMembership } from './membership.js';
import { readWorkSettings } from './settings.js';
import type { createSessionWorkRuntime as Create, SessionWorkOptions, TurnEndInput } from '../../../contracts/lib/session-work/runtime.js';
import type { RunningSessionJob } from '../../../contracts/lib/opencode/session-activity.js';

type Runtime = ReturnType<typeof Create>;
type Client = ReturnType<typeof OpenCode.make>;
type Rows = Awaited<ReturnType<Client['message']['list']>>['data'];
type Settings = ReturnType<NonNullable<SessionWorkOptions['getSettings']>>;
type Plan = { ask: Parameters<typeof buildTurnEndRequest>[0]['ask']; hint: boolean; assist: boolean; background: boolean };
type Result = { kind?: 'workDone' | 'waitingOnYou'; waiting: boolean; review: boolean; hint: boolean; gate: ReturnType<typeof decideAssist> | null };
type Open = { id: string; directory: string; created: number; timer: NodeJS.Timeout | undefined; failures: number; running: boolean; restored: boolean };
type State = {
  opens: Map<string, Open>; clear: typeof clearTimeout; delays: number[]; lineage: SessionWorkOptions['lineage'];
  timers: Map<string, NodeJS.Timeout>; generations: Map<string, number>; serial: number; seen: Set<string>;
  suggested: Map<string, string>; compacted: Map<string, string>;
};
const pending = binding<(state: State, id: string, op: 'queue' | 'restore' | 'archived' | 'failed' | 'settled', job: Open,
  error?: unknown) => 'run' | 'warn' | number | null>('core.workPending');
const event = binding<(state: State, id: string, type: string, directory?: string, message?: string) =>
  'open' | 'restore' | 'retire' | 'renew' | 'revert' | null>('core.workEvent');
const plan = binding<(settings: Settings, input: TurnEndInput, eligible: boolean, open: boolean, files: boolean | null) => Plan | null>('core.workPlan');
const result = binding<(request: Plan, busy: boolean, current: boolean, done: boolean, waiting: boolean, review: boolean,
  notifications: TurnEndInput['notifications'], gate: ReturnType<typeof decideAssist>) => Result>('core.workOutcome');
const busy = binding<(jobs: RunningSessionJob[], start: number, clock: () => number) => boolean>('core.workJobs');
const filter = binding<(rows: Rows) => Rows>('core.workPage');
const settingsFilePath = path.join(openChamberDataDir(), 'settings.json');
function settingsFromDisk() {
  const data = readMergedSettingsSync({ fs, path, settingsFilePath });
  return { ...readWorkSettings(data), reviewOffer: data.sessionReviewOfferEnabled === true };
}
const key = z.string().min(1);
const target = z.object({ sessionID: key });
const envelope = z.discriminatedUnion('type', [
  z.object({ type: z.enum(['session.compacted', 'session.idle', 'session.error', 'session.archived', 'session.deleted', 'session.unarchived']), properties: target }),
  z.object({ type: z.literal('session.status'), properties: target.extend({ status: z.object({ type: z.literal('busy') }) }) }),
  z.object({ type: z.literal('session.shell.started'), properties: target, id: key, created: z.number() }),
  z.object({ type: z.literal('message.updated'), properties: target.extend({
    info: z.object({ role: z.literal('user'), id: key, time: z.object({ created: z.number().optional() }).optional() }),
  }) }),
]);
const wire = z.object({ type: z.enum(['session.compaction.failed', 'session.revert.committed']), data: target });
const timeout = () => AbortSignal.timeout(5000);
const warn = (operation: string) => (error: unknown) =>
  console.warn(`[session-work] ${operation}:`, error instanceof Error ? error.message : String(error));

export const createSessionWorkRuntime: typeof Create = ({
  buildOpenCodeUrl, getOpenCodeAuthHeaders, getSettings = settingsFromDisk, classifierEndpoint, jev, readMetadata, updateMetadata,
  isSessionArchived = async () => false, isWorktreePinned = async () => false, chatRoots, lineage, activityProbe, globalEventHub,
  now = Date.now, openRetryDelaysMs = [2000, 10000, 60000], doneHintDelayMs = 600000,
}) => {
  const state: State = {
    opens: new Map(), clear: clearTimeout, delays: openRetryDelaysMs, lineage, timers: new Map(), generations: new Map(),
    serial: 0, seen: new Set(), suggested: new Map(), compacted: new Map(),
  };
  const { canBeInWork, canClassify } = createWorkMembership({ chatRoots });
  let stopped = false;
  const generation = (id: string) => state.generations.get(id) ?? 0;
  function connect(directory: string) {
    const headers = { ...getOpenCodeAuthHeaders() };
    if (directory) headers['x-opencode-directory'] = encodeURIComponent(directory);
    return OpenCode.make({ baseUrl: buildOpenCodeUrl('/', '').replace(/\/$/, ''), headers });
  }
  async function get(client: Client, sessionID: string, signal: AbortSignal) {
    const session: Awaited<ReturnType<Client['session']['get']>> & { directory?: string } = await client.session.get({ sessionID }, { signal });
    if (session?.id !== sessionID) return null;
    lineage?.remember(sessionID, sessionParentId(session));
    return session;
  }
  async function open({ id, directory, created }: Open) {
    const settings = getSettings();
    if (stopped || !settings.enabled || readWork(await readMetadata(id, directory))?.state === 'open') return 'settled';
    const session = await get(connect(directory), id, timeout());
    if (!session || !canBeInWork(session)) return 'settled';
    if (!settings.pinnedInWork && await isWorktreePinned(session.location?.directory ?? session.directory ?? directory)) return 'settled';
    if (await isSessionArchived(id)) return 'archived';
    if (!stopped) await updateMetadata(id, data => openPatch(data, { requestAt: created, now: now(), pinnedInWork: settings.pinnedInWork }), { directory });
    return 'settled';
  }
  async function attempt(job: Open) {
    job.timer = undefined;
    job.running = true;
    job.restored = false;
    let status: 'failed' | 'settled' | 'archived' = 'failed';
    let failure: unknown;
    try { status = await open(job); } catch (error) { failure = error; }
    job.running = false;
    const action = pending(state, job.id, status, job, failure);
    if (action === 'run') void attempt(job);
    else if (action === 'warn') warn('gave up opening a session for a sent message')(failure);
    else if (action !== null) job.timer = setTimeout(() => void attempt(job), action).unref();
  }
  async function reconcile(id: string, directory: string, renew: boolean) {
    if (lineage?.isChild(id)) return;
    const serial = generation(id);
    try {
      const sign = readWaitingSign(await readMetadata(id, directory));
      if (!sign) return;
      const client = connect(directory);
      const latest = sign.forMessageID.includes('_published_')
        ? (await replyTurn(client, id, sign.forMessageID, timeout()))?.outcome === 'succeeded'
        : newestContentId(filter((await client.message.list({ sessionID: id, order: 'desc', limit: 20 }, { signal: timeout() })).data)) === sign.forMessageID;
      if (latest !== renew) return;
      await updateMetadata(id, data => {
        if (!renew) return dropWaitingSignPatch(data, sign);
        return generation(id) === serial ? renewWaitingSignPatch(data, sign, { now: now() }) : null;
      }, { directory });
    } catch (error) { warn(`could not ${renew ? 'renew' : 'drop'} the waiting sign`)(error); }
  }
  async function renewWaitingSign(id: string) {
    const directory = state.compacted.get(id);
    state.compacted.delete(id);
    if (directory !== undefined) await reconcile(id, directory, true);
  }
  const processWirePayload: Runtime['processWirePayload'] = (payload, directory = '') => {
    if (stopped) return;
    const row = wire.safeParse(payload).data;
    if (row && event(state, row.data.sessionID, row.type, directory) === 'revert') return reconcile(row.data.sessionID, directory, false);
  };
  const processPayload: Runtime['processPayload'] = (payload, hint = '') => {
    if (stopped) return;
    const row = envelope.safeParse(payload).data;
    if (!row) return;
    const id = row.properties.sessionID;
    const directory = payload.properties?.directory || hint;
    const message = row.type === 'message.updated' ? row.properties.info.id : row.type === 'session.shell.started' ? row.id : undefined;
    switch (event(state, id, row.type, directory, message)) {
      case 'renew': void renewWaitingSign(id); break;
      case 'retire': {
        const previous = state.suggested.get(id);
        state.suggested.delete(id);
        void updateMetadata(id, clearSuggestionPatch, { directory: previous }).catch(warn('could not retire a hint'));
        break;
      }
      case 'restore': {
        const job = state.opens.get(id);
        if (job && pending(state, id, 'restore', job) === 'run') void attempt(job);
        break;
      }
      case 'open': {
        if (row.type !== 'session.shell.started' && row.type !== 'message.updated') return;
        const created = row.type === 'session.shell.started' ? row.created : row.properties.info.time?.created ?? now();
        if (!getSettings().enabled) return;
        const job = { id, directory, created, failures: 0, timer: undefined, running: false, restored: false };
        if (pending(state, id, 'queue', job) === 'run') void attempt(job);
      }
    }
  };
  async function background(id: string, start: number) {
    if (!activityProbe) return false;
    const jobs = await activityProbe.fetchRunningBackgroundJobs(id);
    if (jobs && busy(jobs, start, now)) return true;
    const statuses = await activityProbe.fetchActiveSessionStatuses();
    return !!statuses && await activityProbe.hasWorkingChildren(id, statuses) === true;
  }
  const evaluateTurnEnd: Runtime['evaluateTurnEnd'] = async input => {
    const { sessionId: id, directory, notificationReplyId: reply, notifications } = input;
    if (stopped || lineage?.isChild(id)) return null;
    const settings = getSettings();
    if (!plan(settings, input, true, true, null)) return null;
    event(state, id, 'ensure');
    const serial = generation(id);
    const current = () => generation(id) === serial;
    let active = false;
    try {
      const endpoint = await classifierEndpoint();
      if (!endpoint) return null;
      const signal = timeout();
      const client = connect(directory);
      const session = await get(client, id, signal);
      if (!session || session.revert?.messageID || !canClassify(session) || await isSessionArchived(id)) return null;
      const workBefore = readWork(session.metadata);
      const eligible = canBeInWork(session);
      if (!eligible && !notifications?.workDone && !notifications?.waitingOnYou) return null;
      const opened = eligible && settings.enabled && settings.doneHint && readWork(await readMetadata(id, directory))?.state === 'open';
      const published = reply?.includes('_published_') ? publishedAnswer(session.metadata, reply) : undefined;
      const latest = published && await replyTurn(client, id, published.id, signal);
      if (published && latest?.outcome !== 'succeeded') return null;
      const context = published ? null : await loadAssistContext({ signal, readPage: ({ limit, cursor }) =>
        client.message.list({ sessionID: id, limit, ...(cursor ? { cursor } : { order: 'desc' }) }, { signal }) });
      const turn = published ? { assistant: published, user: { text: '', created: latest?.created }, changedFiles: null } : context?.turns.at(-1);
      if (!turn || (reply && reply !== turn.assistant.id)) return null;
      const request = plan(settings, input, eligible, opened, turn.changedFiles ? turn.changedFiles.size > 0 : null);
      if (!request) return null;
      if (request.background) active = await background(id, turn.user.created ?? 0);
      if (stopped || !current()) return null;
      const answer = request.assist ? turn.assistant.text : markdownToPlainText(turn.assistant.text, { fences: 'drop' });
      if (!answer) return null;
      const query = buildTurnEndRequest({
        history: request.assist && context ? turnsToHistory(context.turns.slice(0, -1)) : [],
        request: request.assist ? excerptHead(turn.user.text, 1500) : '', answer: excerptHeadTail(answer, 500, 500), ask: request.ask,
      });
      if (!query) return null;
      const { answers } = await jev.ask(query, endpoint);
      if (stopped) return null;
      const verdict = result(request, active, current(), decideWrapUp(answers), decideWaitingOnYou(answers),
        decideReviewReady(answers), notifications, decideAssist(answers));
      const messageId = turn.assistant.id;
      if (verdict.kind) input.onVerdict?.({ kind: verdict.kind, messageId, isCurrent: () => !stopped && current() });
      if (verdict.waiting) {
        const answeredAt = turn.assistant.completed ?? 0;
        void updateMetadata(id, data => current() ? waitingOnYouPatch(data, { now: now(), forMessageID: messageId, answeredAt, workBefore }) : null,
          { directory }).then(({ changed }) => {
          if (changed && !stopped && !current()) return reconcile(id, directory, false);
        }).catch(warn('could not keep the waiting sign'));
      }
      async function hint(patch: typeof suggestDonePatch) {
        const { changed } = await updateMetadata(id, data => current() ? patch(data, { now: now() }) : null, { directory });
        if (changed) event(state, id, 'suggested', directory);
      }
      if (verdict.review) await hint(offerReviewPatch);
      if (verdict.hint && current()) {
        clearTimeout(state.timers.get(id));
        state.timers.set(id, setTimeout(() => {
          state.timers.delete(id);
          const options = getSettings();
          if (!stopped && options.enabled && options.doneHint) void hint(suggestDonePatch).catch(warn('could not write a done hint'));
        }, doneHintDelayMs).unref());
      }
      return verdict.gate;
    } catch (error) {
      warn('turn-end check failed')(error);
      return active && input.assist.suggestion ? { recap: true, suggestion: false } : null;
    }
  };
  const unsubscribe = globalEventHub?.subscribeEvent(({ payload, directory }) => {
    void processWirePayload(payload, directory === 'global' ? '' : directory);
  });
  function stop() {
    stopped = true;
    unsubscribe?.();
    for (const job of state.opens.values()) clearTimeout(job.timer);
    for (const timer of state.timers.values()) clearTimeout(timer);
    for (const cache of [state.seen, state.opens, state.timers, state.suggested, state.compacted, state.generations]) cache.clear();
  }
  return { evaluateTurnEnd, renewWaitingSign, processPayload, processWirePayload, stop };
};
