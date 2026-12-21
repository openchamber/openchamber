import { z } from 'zod';
import { unwrapOpenCodeResponse } from '../opencode/response-envelope.js';
import { readLead } from './metadata.js';
import { OPERATOR_CHILD_KIND } from '../session-lineage.js';
import type { LeadBriefStore } from './brief-store.js';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import type { TranslatedEvent } from '../event-stream/translate-v2.js';
import { openDigest } from './metadata.js';
import type { LeadDigest } from './metadata.js';
import type { QuietCompaction } from '../event-stream/quiet-compaction.js';
import { archivedWithOverlay } from '../session-index/index.js';
import type { ArchiveOverlay } from '../session-index/index.js';
import { noticeWhenSent } from '../opencode-trust/fetch-guard.js';
import { createMessageId } from '../dispatch-results/message.js';

export const SLEEP_COMPACTION_MIN_TOKENS = 200_000;
const SLEEP_COMPACTION_WINDOW_SHARE = 0.75;
const DEFAULT_CACHE_LIFETIME_MS = 60 * 60 * 1000;
const CLAUDE_CACHE_LIFETIME_MS = 5 * 60 * 1000;
const AFTER_CACHE_MS = 30 * 1000;
const READ_TIMEOUT_MS = 10 * 1000;
const PENDING_TTL_MS = 2 * 60 * 1000;
const INVENTORY_RETRY_MS = 1000;
const INVENTORY_MAX_RETRY_MS = 60_000;

export interface LeadChild {
  id: string;
  title?: string | undefined;
  status?: { type: string } | undefined;
}

interface SleepAttempt {
  stop: AbortController;
  sent: boolean;
}

export interface LeadModel {
  id: string;
  providerID: string;
  family: string | null;
  modelID: string | null;
  cacheLifetimeMs: number | null;
  window: number | null;
}

export interface SessionLeadRuntimeOptions {
  briefs: Pick<LeadBriefStore, 'read' | 'remove'>;
  readSessionMetadata: (sessionId: string, options: { directory: string }) => Promise<SessionMetadata | null | undefined>;
  buildOpenCodeUrl: (route: string, directory: string) => string | URL;
  getOpenCodeAuthHeaders: () => Record<string, string>;
  readModel: (sessionId: string, directory: string) => Promise<LeadModel | null>;
  readSettings?: (() => Promise<{ leadsAutoCompact?: unknown }>) | undefined;
  isSessionWarm?: ((sessionId: string, cacheLifetimeMs: number) => boolean) | undefined;
  listChildren: (sessionId: string) => Promise<LeadChild[]>;
  listLeads: (signal: AbortSignal) => Promise<{ id: string; directory: string }[]>;
  readArchiveOverlay: () => Promise<ArchiveOverlay>;
  inboxEmpty: (sessionID: string, directory: string, signal: AbortSignal) => Promise<boolean>;
  runInArchiveQueue: <Result>(sessionId: string, work: () => Promise<Result>) => Promise<Result>;
  clearInherited: (sessionId: string, parentId: string, directory: string) => Promise<{ changed: boolean }>;
  quiet?: Pick<QuietCompaction, 'mark' | 'unmark'> | undefined;
  fetchImpl?: typeof fetch;
  requestDeadline?: () => AbortSignal;
  now?: () => number;
  setTimer?: typeof setTimeout;
  clearTimer?: typeof clearTimeout;
  warn?: (...args: unknown[]) => void;
}

const metadataLinkSchema = z.object({ openchamber: z.object({ kind: z.enum(['workflow-agent', OPERATOR_CHILD_KIND]), parentID: z.string() }) });

const sessionEventSchema = z.object({
  type: z.enum(['session.idle', 'session.deleted', 'session.status', 'session.created', 'session.archived']),
  properties: z.object({
    sessionID: z.string().min(1),
    status: z.object({ type: z.string() }).optional(),
    info: z.object({ parentID: z.string().optional(), metadata: metadataLinkSchema.optional().catch(undefined) }).optional(),
  }),
});

const tokensSchema = z.object({
  input: z.number().catch(0),
  output: z.number().catch(0),
  reasoning: z.number().catch(0),
  cache: z.object({ read: z.number().catch(0), write: z.number().catch(0) }).catch({ read: 0, write: 0 }),
});
const timeSchema = z.object({ created: z.number().optional().catch(undefined), completed: z.number().optional().catch(undefined) });
const contextSchema = z.array(z.object({ type: z.string(), tokens: tokensSchema.optional(), time: timeSchema.optional().catch(undefined) }).passthrough());
const activeSchema = z.record(z.string(), z.unknown());
const compactionsSchema = z.array(z.object({ type: z.string(), id: z.string().optional(), status: z.string().optional() }).passthrough());
const sessionStateSchema = z.object({ revert: z.unknown().optional(), time: z.object({ archived: z.number().nullish() }).optional() });

const sleepLifetime = (model: LeadModel | null) => {
  if (model?.cacheLifetimeMs) return model.cacheLifetimeMs;
  const isClaude = model !== null && (model.providerID === 'claude-agent' || [model.id, model.family, model.modelID].some((name) => name?.includes('claude')));
  return isClaude ? CLAUDE_CACHE_LIFETIME_MS : DEFAULT_CACHE_LIFETIME_MS;
};

const sleepThreshold = (window: number | null) => (
  window === null ? SLEEP_COMPACTION_MIN_TOKENS : Math.min(SLEEP_COMPACTION_MIN_TOKENS, window * SLEEP_COMPACTION_WINDOW_SHARE)
);

const SLEEP_NEWS_LINES = 5;

const formatList = (items: readonly string[]) => items.map((item) => `- ${item}`).join('\n');

export const sleepSummaryText = ({ sessionId, digest, children }: { sessionId: string; digest: LeadDigest | undefined; children: LeadChild[] | null }) => {
  const sections = [
    'This lead slept past its prompt cache, so OpenChamber replaced the conversation before this point with this note instead of a model-written summary.'
      + ` The brief and the lead rules are still in your context, and the earlier conversation stays readable with session.messages for sessionId ${sessionId}`
      + ' as the lead rules describe. Read it when something below is not enough to go on.',
  ];
  if (digest) {
    if (digest.questions.length > 0) {
      sections.push(`Question cards waiting on the user, as the digest last had them (lead.digest without arguments returns them in full):\n${formatList(digest.questions.map(({ id, title, recommended }) => `${id}: ${title}${recommended ? ` (you recommended: ${recommended})` : ''}`))}`);
    }
    if (digest.tracks.length > 0) {
      sections.push(`Tracks in the digest:\n${formatList(digest.tracks.map(({ id, title, line, sessionId }) => `${id}: ${[title, line].filter(Boolean).join(': ')}${sessionId ? ` (${sessionId})` : ''}`))}`);
    }
    if (digest.news.length > 0) sections.push(`The last news you wrote for the user:\n${formatList(digest.news.slice(-SLEEP_NEWS_LINES).map(({ text }) => text))}`);
    if (digest.suggestions.length > 0) sections.push(`Work you offered the user next:\n${formatList(digest.suggestions)}`);
  } else {
    sections.push('The digest was never written.');
  }
  if (children === null) {
    sections.push('The sessions you created with ownWork could not be read just now; session.list with mine: true lists them.');
  } else if (children.length > 0) {
    sections.push(`Sessions you created with ownWork, not archived:\n${formatList(children.map((child) => `${child.title || child.id} (${child.id}): ${child.status?.type ?? 'unknown'}`))}`);
  }
  return sections.join('\n\n');
};

export const createSessionLeadRuntime = ({
  briefs,
  readSessionMetadata,
  buildOpenCodeUrl,
  getOpenCodeAuthHeaders,
  readModel,
  readSettings = async () => ({}),
  isSessionWarm,
  listChildren,
  listLeads,
  readArchiveOverlay,
  inboxEmpty,
  runInArchiveQueue,
  clearInherited,
  quiet,
  fetchImpl = fetch,
  requestDeadline = () => AbortSignal.timeout(READ_TIMEOUT_MS),
  now = Date.now,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  warn = (...args) => console.warn(...args),
}: SessionLeadRuntimeOptions) => {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const generations = new Map<string, number>();
  const attempts = new Map<string, Set<SleepAttempt>>();
  const pending = new Map<string, { at: number; digest: LeadDigest | undefined; inputID: string }>();
  const idles = new Map<string, number>();
  let resumeController: AbortController | null = null;
  let resumeRetry: ReturnType<typeof setTimeout> | null = null;

  const nextGeneration = (sessionId: string) => {
    const generation = (generations.get(sessionId) ?? 0) + 1;
    generations.set(sessionId, generation);
    return generation;
  };
  const isCurrent = (sessionId: string, generation: number) => (generations.get(sessionId) ?? 0) === generation;

  const cancel = (sessionId: string) => {
    const timer = timers.get(sessionId);
    if (timer) clearTimer(timer);
    timers.delete(sessionId);
    nextGeneration(sessionId);
  };

  const request = async (route: string, directory: string, init: RequestInit = {}, onSent?: () => void) => {
    const signal = init.signal ?? requestDeadline();
    const timedOut = new Promise<never>((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
    const options: RequestInit = {
      ...init,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'x-opencode-directory': encodeURIComponent(directory),
        ...getOpenCodeAuthHeaders(),
      },
      signal,
    };
    const response = await Promise.race([fetchImpl(buildOpenCodeUrl(route, ''), onSent ? noticeWhenSent(options, onSent) : options), timedOut]);
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error(`OpenCode answered ${response.status} for ${route}`);
    }
    return unwrapOpenCodeResponse(await response.json());
  };

  const lastTurn = async (sessionId: string, directory: string) => {
    const messages = contextSchema.parse(await request(`/api/session/${encodeURIComponent(sessionId)}/context`, directory));
    const measured = messages.filter((message) => message.type === 'assistant').findLast((message) => message.tokens)?.tokens;
    const endedAt = Math.max(...messages.map((message) => message.time?.completed ?? message.time?.created ?? -Infinity));
    return {
      tokens: measured ? measured.input + measured.output + measured.reasoning + measured.cache.read + measured.cache.write : 0,
      endedAt: Number.isFinite(endedAt) ? endedAt : null,
    };
  };

  const isBusy = async (sessionId: string) => Boolean(activeSchema.parse(await request('/api/session/active', ''))[sessionId]);

  const schedule = (sessionId: string, directory: string, deadline: number) => {
    cancel(sessionId);
    const generation = generations.get(sessionId) ?? 0;
    timers.set(sessionId, setTimer(() => {
      timers.delete(sessionId);
      if (!isCurrent(sessionId, generation)) return;
      const attempt: SleepAttempt = { stop: new AbortController(), sent: false };
      const running = attempts.get(sessionId) ?? new Set<SleepAttempt>();
      attempts.set(sessionId, running.add(attempt));
      return sleep(sessionId, directory, generation, attempt)
        .catch((error) => warn('[session-lead] sleep compaction failed:', error instanceof Error ? error.message : String(error)))
        .finally(() => {
          running.delete(attempt);
          if (running.size === 0) attempts.delete(sessionId);
        });
    }, Math.max(0, deadline - now())));
  };

  const sleep = async (sessionId: string, directory: string, generation: number, attempt: SleepAttempt) => {
    const settings = await readSettings().catch((error: Error) => {
      warn('[session-lead] could not read settings; skipping this sleep compaction:', error.message);
      return null;
    });
    if (!settings || settings.leadsAutoCompact === false) return;
    const model = await readModel(sessionId, directory).catch(() => null);
    const cacheLifetimeMs = sleepLifetime(model);
    const turn = await lastTurn(sessionId, directory);
    if (turn.tokens < sleepThreshold(model?.window ?? null)) return;
    if (!isCurrent(sessionId, generation)) return;
    const idleAt = Math.max(turn.endedAt ?? -Infinity, idles.get(sessionId) ?? -Infinity);
    if (Number.isFinite(idleAt) && idleAt + cacheLifetimeMs + AFTER_CACHE_MS > now()) {
      schedule(sessionId, directory, idleAt + cacheLifetimeMs + AFTER_CACHE_MS);
      return;
    }
    if (isSessionWarm?.(sessionId, cacheLifetimeMs)) return;
    const lead = readLead(await readSessionMetadata(sessionId, { directory }));
    if (!lead) return;
    const hasBrief = await briefs.read(sessionId).then((brief) => brief !== null, (error: Error) => {
      warn('[session-lead] could not read the brief before sleeping; the model writes the summary:', error.message);
      return false;
    });
    if (await isBusy(sessionId)) return;
    try {
      const outcome = await runInArchiveQueue(sessionId, async () => {
        await quiet?.mark(sessionId);
        const session = sessionStateSchema.parse(await request(`/api/session/${encodeURIComponent(sessionId)}`, directory));
        const busy = await isBusy(sessionId);
        const archived = archivedWithOverlay(sessionId, session.time?.archived ?? null, await readArchiveOverlay());
        if (session.revert != null || archived != null || busy) return 'skipped';
        if (!await inboxEmpty(sessionId, directory, AbortSignal.any([requestDeadline(), attempt.stop.signal]))) return 'skipped';
        if (!isCurrent(sessionId, generation) || attempt.stop.signal.aborted) return 'skipped';
        const inputID = createMessageId(now());
        if (hasBrief) pending.set(sessionId, { at: now(), digest: openDigest(lead), inputID });
        const deadline = requestDeadline();
        try {
          await request(`/api/session/${encodeURIComponent(sessionId)}/compact`, directory, { method: 'POST', body: JSON.stringify({ id: inputID }), signal: AbortSignal.any([deadline, attempt.stop.signal]) }, () => { attempt.sent = true; });
          return 'acknowledged';
        } catch (error) {
          if (attempt.sent && deadline.aborted) return 'unacknowledged';
          if (!attempt.sent && attempt.stop.signal.aborted) return 'stopped';
          throw error;
        }
      });
      if (outcome === 'stopped') pending.delete(sessionId);
      if (outcome === 'skipped' || outcome === 'stopped') quiet?.unmark(sessionId);
      if (outcome === 'unacknowledged') warn('[session-lead] OpenCode did not acknowledge a sleep compaction in time; it may still run');
    } catch (error) {
      pending.delete(sessionId);
      quiet?.unmark(sessionId);
      throw error;
    }
  };

  const arm = async (sessionId: string, directory: string, idleSince: () => Promise<number>, isResumeCurrent = () => true) => {
    const seen = generations.get(sessionId) ?? 0;
    const lead = readLead(await readSessionMetadata(sessionId, { directory }).catch(() => undefined));
    if (!lead) return;
    const lifetime = sleepLifetime(await readModel(sessionId, directory).catch(() => null));
    const idleAt = await idleSince();
    if (!isCurrent(sessionId, seen) || !isResumeCurrent()) return;
    schedule(sessionId, directory, idleAt + lifetime + AFTER_CACHE_MS);
  };

  const pauseResume = () => {
    resumeController?.abort();
    resumeController = null;
    if (resumeRetry !== null) clearTimer(resumeRetry);
    resumeRetry = null;
  };

  const restoreTimers = async (signal: AbortSignal, retryDelay: number) => {
    const current = () => !signal.aborted;
    let leads;
    try {
      leads = await listLeads(signal);
    } catch (error) {
      if (!current()) return;
      warn('[session-lead] could not list leads to resume sleep compaction:', error instanceof Error ? error.message : String(error));
      resumeRetry = setTimer(() => {
        if (!current()) return;
        resumeRetry = null;
        return restoreTimers(signal, Math.min(retryDelay * 2, INVENTORY_MAX_RETRY_MS));
      }, retryDelay);
      resumeRetry.unref?.();
      return;
    }
    if (!current()) return;
    for (const { id, directory } of leads) {
      const idleSince = async () => {
        const turn = await lastTurn(id, directory).catch(() => null);
        if (!turn) return now();
        const latest = Math.max(turn.endedAt ?? -Infinity, idles.get(id) ?? -Infinity);
        return Number.isFinite(latest) ? latest : now();
      };
      void arm(id, directory, idleSince, current);
    }
  };

  const resumeSleep = () => {
    pauseResume();
    resumeController = new AbortController();
    return restoreTimers(resumeController.signal, INVENTORY_RETRY_MS);
  };

  const processPayload = (payload: TranslatedEvent, directory: string) => {
    const event = sessionEventSchema.safeParse(payload);
    if (!event.success) return;
    const { sessionID, status, info } = event.data.properties;
    if (event.data.type === 'session.created') {
      if (info?.parentID && info.metadata?.openchamber.parentID !== info.parentID) {
        void clearInherited(sessionID, info.parentID, directory).catch((error) => warn('[session-lead] could not clear what a child copied from its parent:', error instanceof Error ? error.message : String(error)));
      }
      return;
    }
    if (event.data.type === 'session.deleted') {
      cancel(sessionID);
      idles.delete(sessionID);
      pending.delete(sessionID);
      void briefs.remove(sessionID).catch((error) => warn('[session-lead] could not remove a deleted lead\'s brief:', error instanceof Error ? error.message : String(error)));
      return;
    }
    if (event.data.type === 'session.status') {
      if (status?.type === 'busy' || status?.type === 'retry') cancel(sessionID);
      return;
    }
    if (event.data.type === 'session.archived') {
      for (const attempt of attempts.get(sessionID) ?? []) if (!attempt.sent) attempt.stop.abort();
      return;
    }
    const idleAt = now();
    idles.set(sessionID, idleAt);
    void arm(sessionID, directory, () => Promise.resolve(idleAt));
  };

  const runningCompactionId = async (sessionId: string, directory: string) => (
    compactionsSchema.parse(await request(`/api/session/${encodeURIComponent(sessionId)}/context`, directory)).findLast((message) => message.type === 'compaction' && message.status === 'running')?.id
  );

  const sleepSummary = async (sessionId: string, directory: string) => {
    const entry = pending.get(sessionId);
    if (!entry) return null;
    if (now() - entry.at > PENDING_TTL_MS) {
      pending.delete(sessionId);
      return null;
    }
    if (await runningCompactionId(sessionId, directory).catch(() => null) !== entry.inputID) return null;
    pending.delete(sessionId);
    const children = await listChildren(sessionId).catch(() => null);
    return sleepSummaryText({ sessionId, digest: entry.digest, children });
  };

  const stop = () => {
    pauseResume();
    for (const sessionId of [...timers.keys()]) cancel(sessionId);
  };

  return { processPayload, resumeSleep, pauseResume, sleepSummary, isBusy, stop };
};
