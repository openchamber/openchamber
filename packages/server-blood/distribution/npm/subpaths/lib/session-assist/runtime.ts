import fs from 'node:fs';
import path from 'node:path';
import { OpenCode } from '@opencode/client';
import { z } from 'zod';
import { binding } from '../../native.js';
import { sessionParentId } from '../session-lineage.js';
import { readMergedSettingsSync } from '../settings/settings-files.js';
import { openChamberDataDir } from '../shared/data-dir.js';
import { fittingChars } from '../small-model/input-budget.js';
import { loadAssistContext, newestContentId } from './context.js';
import { buildAssistPrompt, buildAssistSystemPrompt } from './prompt.js';
import { NO_REPLIES, readReplies } from './replies.js';
import type { AssistTargets } from '../../../contracts/lib/session-assist/contracts.js';
import type { AssistEvent, SessionAssist, SessionAssistOptions, sessionAssistPatch as Patch,
  createSessionAssistRuntime as Create } from '../../../contracts/lib/session-assist/runtime.js';
import type { TurnEndInput, TurnNotificationVerdict } from '../../../contracts/lib/session-work/runtime.js';

type Run = { allowed: AssistTargets; armedAt: number; directory: string };
type Verdict = TurnNotificationVerdict | null;
type Draft = Pick<SessionAssist, 'recap' | 'replies' | 'quote' | 'asked'>;
type Change = Parameters<NonNullable<SessionAssistOptions['onPendingChange']>>[0];
type Payload = { sessionId: string; directory: string; action: 'idle' | 'retire' | 'invalidate' };
type Gate = { armedAt: number };
type Schedule = {
  stopped: boolean; clearTimer: typeof clearTimeout; quietMs: number; targets: NonNullable<SessionAssistOptions['getTargets']>;
  timers: Map<string, Gate & { timer: NodeJS.Timeout }>; gates: Map<string, Gate>;
  inflight: Map<string, Gate & { controller: AbortController }>; ready: Map<string, Run>;
  started: Map<string, number>; announced: Map<string, string>;
};
const event = binding<(state: Schedule, payload: AssistEvent | null | undefined, hint: string) => Payload | null>('core.assistEvent');
const pending = binding<(state: Schedule, sessionId: string, directory: string) => Change | null>('core.assistPending');
const schedule = binding<{
  (state: Schedule, id: string, op: 'cancel' | 'invalidate'): void;
  (state: Schedule, id: string, op: 'finished'): Run | undefined;
  (state: Schedule, id: string, op: 'gate', gate: Gate): boolean;
  (state: Schedule, id: string, op: 'start', run: Run): boolean;
  (state: Schedule, id: string, op: 'delay', run: Run): number;
}>('core.assistSchedule');
const gateInput = binding<(id: string, directory: string, enabled: AssistTargets, reply: string | undefined,
  verdict: (value: Verdict) => void) => TurnEndInput>('core.assistGate');
const generate = binding<(text: string | undefined, targets: AssistTargets, patterns: typeof syntax, language: string, answer: string,
  read: typeof readReplies, empty: typeof NO_REPLIES) => Draft | null>('core.assistGenerated');
const finalize = binding<(draft: Draft, targets: AssistTargets, empty: typeof NO_REPLIES, id: string) =>
  SessionAssist | null>('core.assistFinal');
const stored = z.object({ openchamber: z.object({ assist: z.object({ recap: z.string().trim().min(1), generatedAt: z.number().catch(0) }) }) });
const patch = binding<(assist: SessionAssist | null, reason: 'revert' | undefined, current: unknown, schema: typeof stored) =>
  ReturnType<ReturnType<typeof Patch>>>('core.assistPatch');
export const sessionAssistPatch: typeof Patch = (assist, reason) => current => patch(assist, reason, current, stored);
const syntax = { fence: /```(?:json)?\s*([\s\S]*?)```/i, cyrillic: /[\u0400-\u04ff]/, cjk: /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/ };
const settingsFilePath = path.join(openChamberDataDir(), 'settings.json');
function settingsTargets() {
  const settings = readMergedSettingsSync({ fs, path, settingsFilePath });
  return {
    recap: settings.sessionRecapEnabled !== false, suggestion: settings.sessionSuggestionEnabled !== false,
    workDone: settings.notifyOnWorkDone === true, waitingOnYou: settings.notifyOnWaitingOnYou === true,
  };
}

function reportFailure(error: unknown) {
  const status = Number(error && typeof error === 'object' && 'statusCode' in error ? error.statusCode : undefined);
  const code = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' ? error.code : '';
  if (status === 404 || code === 'context-too-small' || code === 'output-exhausted') return;
  const tag = error && typeof error === 'object' && '_tag' in error && typeof error._tag === 'string' ? error._tag.trim() : '';
  const message = error && typeof error === 'object' && 'message' in error && typeof error.message === 'string' ? error.message : '';
  const details = [Number.isFinite(status) ? `status ${status}` : '', code.trim() ? `code ${code.trim()}` : '',
    message.trim().replace(/\s+/g, ' ').slice(0, 300), tag ? `tag ${tag}` : ''];
  console.warn('[session-assist] generation failed', details.filter(Boolean).join(' | '));
}

export const createSessionAssistRuntime: typeof Create = ({
  buildOpenCodeUrl, getOpenCodeAuthHeaders, getSmallModelService, getTargets = settingsTargets, quietMs = 60000,
  persistSessionAssist, isSessionArchived = async () => false, isLead, evaluateTurn, lineage, onPendingChange,
}) => {
  const state = {
    stopped: false, clearTimer: clearTimeout, quietMs, targets: getTargets,
    timers: new Map<string, { timer: NodeJS.Timeout; armedAt: number }>(),
    gates: new Map<string, { armedAt: number }>(), inflight: new Map<string, { controller: AbortController; armedAt: number }>(),
    ready: new Map<string, Run>(), started: new Map<string, number>(), announced: new Map<string, string>(),
  };
  const saved = new Map<string, string>();
  const notices = new Set<string>();
  let parked = false;
  function announce(id: string, directory = '') {
    const change = pending(state, id, directory);
    if (change) onPendingChange?.(change);
  }
  function invalidate(id: string) {
    schedule(state, id, 'invalidate');
    announce(id);
  }
  const url = () => buildOpenCodeUrl('/', '').replace(/\/$/, '');
  async function produce(id: string, { allowed, directory }: Run, signal: AbortSignal) {
    const enabled = getTargets();
    const targets = {
      recap: enabled.recap && allowed.recap && !(await isLead?.(id)),
      suggestion: enabled.suggestion && allowed.suggestion,
    };
    if (!targets.recap && !targets.suggestion) return;
    const baseUrl = url();
    const headers = { ...getOpenCodeAuthHeaders() };
    if (directory) headers['x-opencode-directory'] = encodeURIComponent(directory);
    const client = OpenCode.make({ baseUrl, headers });
    const options = () => ({ signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]) });
    function current() {
      signal.throwIfAborted();
      if (url() !== baseUrl) throw new Error('Session assist runtime changed');
    }
    const session = await client.session.get({ sessionID: id }, options());
    current();
    if (session?.id !== id) return;
    const parent = sessionParentId(session);
    lineage?.remember(id, parent);
    if (parent || session.revert?.messageID || await isSessionArchived(id)) return;
    const context = await loadAssistContext({
      signal, readPage: ({ limit, cursor }) => client.message.list({ sessionID: id, limit, ...(cursor ? { cursor } : { order: 'desc' }) }, options()),
    });
    current();
    if (!context) return;
    const { last, turns } = context;
    const service = await getSmallModelService();
    const selection = { directory, preferredProviderID: last.providerID, preferredModelID: last.modelID };
    const model = await service.describeSmallModel(selection);
    current();
    if (!model) return;
    if (model.localEndpoint && model.providerID === last.providerID && model.modelID === last.modelID) {
      const key = `${last.providerID}/${last.modelID}`;
      if (!notices.has(key)) {
        notices.add(key);
        console.log(`[session-assist] skipped: ${key} is served from a local endpoint and is the session's own model, so a side request would evict its prompt cache. Set a different Small Model to get a recap or suggested replies`);
      }
      return;
    }
    const system = buildAssistSystemPrompt(targets);
    const charBudget = model.inputCharBudget - system.length - 512;
    let prompt = buildAssistPrompt(turns, targets, charBudget);
    while (prompt) {
      const limit = fittingChars({ text: prompt.text, around: system, charBudget, tokenCap: model.inputTokenCap });
      if (limit >= prompt.text.length) break;
      prompt = buildAssistPrompt(turns, targets, limit);
    }
    if (!prompt) return;
    let response;
    try {
      response = await service.generateSmallModelText({ ...selection, prompt: prompt.text, system, onOverflow: 'error', timeoutMs: 120000, signal });
    } catch (error) {
      if (!signal.aborted) reportFailure(error);
      return;
    }
    current();
    const draft = generate(response?.text, targets, syntax, prompt.language, last.text, readReplies, NO_REPLIES);
    if (!draft) return;
    const tail = await client.message.list({ sessionID: id, limit: 8, order: 'desc' }, options());
    current();
    if (newestContentId(tail?.data) !== last.id) return;
    const fresh = await client.session.get({ sessionID: id }, options());
    current();
    if (fresh?.id !== id || fresh.revert?.messageID || fresh.location?.directory !== session.location?.directory || await isSessionArchived(id)) return;
    current();
    const latest = getTargets();
    const recap = latest.recap && allowed.recap && !(draft.recap && await isLead?.(id));
    current();
    const assist = finalize(draft, { recap, suggestion: latest.suggestion && allowed.suggestion }, NO_REPLIES, last.id);
    if (!assist) return;
    await persistSessionAssist?.(id, directory, assist);
    saved.set(id, directory);
  }
  function start(id: string, run: Run) {
    if (!schedule(state, id, 'start', run)) return;
    const controller = new AbortController();
    state.inflight.set(id, { controller, armedAt: run.armedAt });
    void produce(id, run, controller.signal).catch(() => {
      if (!controller.signal.aborted) console.warn('[session-assist] failed to read or save assistance');
    }).finally(() => {
      const next = schedule(state, id, 'finished');
      if (next) start(id, next);
      announce(id);
    });
  }
  function arm(id: string, run: Run) {
    schedule(state, id, 'cancel');
    const timer = setTimeout(() => {
      state.timers.delete(id);
      start(id, run);
      announce(id);
    }, schedule(state, id, 'delay', run));
    timer.unref?.();
    state.timers.set(id, { timer, armedAt: run.armedAt });
    announce(id, run.directory);
  }
  const all = { recap: true, suggestion: true };
  function idle(id: string, directory: string, reply?: string) {
    schedule(state, id, 'cancel');
    const armedAt = Date.now();
    let verdict: Verdict = null;
    const input = gateInput(id, directory, getTargets(), reply, value => { verdict = value; });
    const assist = input.assist.recap || input.assist.suggestion;
    const classify = Boolean(input.notifications);
    if (!assist) {
      state.gates.delete(id);
      announce(id);
      if (!classify) return;
    }
    if (!evaluateTurn) {
      if (assist) arm(id, { directory, armedAt, allowed: all });
      return;
    }
    const gate = { armedAt };
    if (assist) {
      state.gates.set(id, gate);
      announce(id, directory);
    }
    const evaluated = evaluateTurn(input).catch(() => null).then(result => {
      if (!schedule(state, id, 'gate', gate)) return;
      const allowed = result ?? all;
      if (allowed.recap || allowed.suggestion) arm(id, { directory, armedAt, allowed });
      announce(id);
    });
    if (classify) return evaluated.then(() => verdict);
  }
  return {
    processPayload(payload, hint = '', reply) {
      if (state.stopped) return;
      if (!persistSessionAssist) {
        if (!parked) console.log('[session-assist] parked: no session metadata store is wired, so a recap could not be saved');
        parked = true;
        return;
      }
      const change = event(state, payload, hint);
      if (!change) return;
      const { sessionId: id, action, directory } = change;
      if (action === 'idle') return lineage?.isChild(id) === true ? undefined : idle(id, directory, reply);
      invalidate(id);
      if (action === 'retire' && saved.has(id)) {
        const path = directory || saved.get(id);
        saved.delete(id);
        void Promise.resolve(persistSessionAssist(id, path, null)).catch(() => console.warn('[session-assist] failed to retire a stale assist'));
      }
    },
    onRevertCommitted(id, directory) {
      if (state.stopped) return;
      invalidate(id);
      saved.delete(id);
      void Promise.resolve(persistSessionAssist?.(id, directory, null, 'revert')).catch(() => console.warn('[session-assist] failed to clear reverted assistance'));
    },
    stop() {
      state.stopped = true;
      for (const id of state.timers.keys()) schedule(state, id, 'cancel');
      state.gates.clear();
      state.ready.clear();
      state.started.clear();
      for (const { controller } of state.inflight.values()) controller.abort();
    },
    hasLiveWork: () => state.announced.size > 0,
  };
};
