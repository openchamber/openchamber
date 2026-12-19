import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import { assertOpenCodeApiResponse } from '../opencode/prompt-response.js';
import { unwrapOpenCodeResponse } from '../opencode/response-envelope.js';
import { createMessageId, escapeAttribute } from '../dispatch-results/runtime.js';
import { createHubSubscription } from '../event-stream/hub-subscription.js';
import { isTrackedItemInput, parseTrackedItem, threadInstance, trackedItemKey } from '../tracked-items/items.js';
import type { createTrackedItemReaders } from '../tracked-items/readers.js';
import type { SettingsDocument } from '../settings/settings-helpers.js';
import { armQueueRemoval, cleanQueueRemovalReason, latestQueueRemovalSchema, observeQueueRemoval, queueRemovalStateSchema } from './queue-removal.js';
import { CLEANUP_GRACE_MS, cleanupMayArchive, type ReadProviderRemote } from './worktree.js';
import { createReadClock, UNREADABLE_EVENT_TEXT, UNREADABLE_LIMIT_MINUTES, UNREADABLE_NEXT } from './unreadable.js';

const FILE_NAME = 'pr-watch.json';
const FILE_VERSION = 1;
const INTEREST_OWNER = 'pr-watch';
const MAX_WATCHES = 200;
const QUIET_MS = 500;
const RETRY_BASE_DELAY_MS = 2_000;
const RETRY_MAX_DELAY_MS = 60_000;
const MAX_DELIVERY_FAILURES = 8;
const FETCH_TIMEOUT_MS = 15_000;
export const PR_WATCH_SOURCE = 'openchamber-pr-watch';

const EVENT_TEXT = {
  merged: 'it was merged',
  closed: 'it was closed without merging',
  'checks-failed': 'a check failed',
  'checks-passed': 'every check passed',
  conflict: 'it conflicts with its base branch',
  behind: 'its branch is behind the base branch',
  'queue-removed': 'it was removed from the merge queue',
  activity: 'someone commented or reviewed',
  unreadable: UNREADABLE_EVENT_TEXT,
};
export type PrWatchEvent = keyof typeof EVENT_TEXT;
const EVENTS: PrWatchEvent[] = ['merged', 'closed', 'checks-failed', 'checks-passed', 'conflict', 'behind', 'queue-removed', 'activity', 'unreadable'];

const sessionIdSchema = z.string().regex(/^[A-Za-z0-9_-]{4,128}$/);
const snapshotSchema = z.object({
  state: z.enum(['open', 'closed', 'merged']),
  headSha: z.string().nullable(),
  checks: z.enum(['success', 'failure', 'pending', 'unknown']).nullable(),
  merge: z.string().nullable(),
  activity: z.number().int().nonnegative().nullable(),
  title: z.string(),
});
const watchSchema = z.object({
  sessionID: sessionIdSchema,
  directory: z.string().min(1),
  url: z.string().min(1),
  item: z.unknown(),
  startedAt: z.number().finite().nonnegative(),
  baselineAt: z.number().finite().nonnegative().catch(0),
  last: snapshotSchema.nullable(),
  queueRemoval: queueRemovalStateSchema,
  wake: z.object({
    events: z.array(z.enum(EVENTS)).min(1),
    messageID: z.string().nullable(),
    failedChecks: z.array(z.string()).catch([]),
    authors: z.array(z.string()).catch([]),
    queueRemovalReason: z.string().optional().transform(cleanQueueRemovalReason).catch(undefined),
    notBefore: z.number().finite().nonnegative().optional().catch(undefined),
  }).nullable(),
});
const detailsSchema = z.object({
  failedChecks: z.array(z.string()).catch([]),
  recentActivity: z.array(z.object({ author: z.string() })).catch([]),
});
const storedFileSchema = z.object({ revision: z.number().int().nonnegative().optional(), watches: z.array(z.unknown()) });
const errorCodeSchema = z.object({ code: z.string() });
const isFailureObject = (value: unknown): value is object => value !== null
  && (typeof value === 'object' || typeof value === 'function');
const hasFailureMessage = (value: unknown): value is { message: unknown } => isFailureObject(value) && 'message' in value;
const hasHttpStatus = (value: unknown): value is { status: number } => isFailureObject(value)
  && 'status' in value && Number.isInteger(value.status);
const failureMessage = (cause: unknown) => hasFailureMessage(cause) ? cause.message : undefined;
const pullStateSchema = z.object({
  state: z.enum(['open', 'closed', 'merged']),
  title: z.string().optional(),
  headSha: z.string().optional(),
  head: z.string().optional(),
  headRepository: z.string().optional(),
  mergeableState: z.string().nullable().optional(),
  checks: z.object({ state: z.enum(['success', 'failure', 'pending', 'unknown']) }).nullable().optional(),
  activity: z.number().int().nonnegative().optional(),
  latestQueueRemoval: latestQueueRemovalSchema,
});
const statusEventSchema = z.object({
  type: z.literal('session.status'),
  properties: z.object({ sessionID: z.string().min(1), status: z.object({ type: z.string().min(1) }) }),
});
const deletedEventSchema = z.object({
  type: z.literal('session.deleted'),
  properties: z.object({ sessionID: z.string().min(1) }),
});

const httpError = (message: string, status: number) => Object.assign(new Error(message), { status });

const retryDelay = (failures: number) => Math.min(RETRY_BASE_DELAY_MS * 2 ** Math.max(failures - 1, 0), RETRY_MAX_DELAY_MS);

export type PrWatchSnapshot = z.infer<typeof snapshotSchema>;
type Wake = NonNullable<z.infer<typeof watchSchema>['wake']>;
type ThreadItem = Extract<NonNullable<ReturnType<typeof parseTrackedItem>>, { number: number }>;
type Watch = Omit<z.infer<typeof watchSchema>, 'item'> & { item: ThreadItem };
type WakingWatch = Watch & { wake: Wake };
type Readers = Pick<ReturnType<typeof createTrackedItemReaders>, 'sourceControl'>;
type PullSummaryReference = { number: number };
type OpenCodeRequestHeaders = { Accept: string; 'Content-Type'?: string };

export interface PrWatchEventHub {
  subscribeEvent: (listener: (event: { translated?: () => unknown[] } | null) => void) => () => void;
  subscribeStatus: (listener: (status: { type: string } | null) => void) => () => void;
  isConnected?: () => boolean;
}

const isPullItem = (item: ReturnType<typeof parseTrackedItem>): item is ThreadItem => item?.kind === 'pull';

export interface PrWatchInput {
  sessionID: unknown;
  directory: string | null;
  url: unknown;
}

export interface TrackedWatchState {
  key: string;
  state: unknown;
  requestedAt?: number;
}

export interface PrWatchTrackedItems {
  setServerInterest: (owner: string, items: Map<string, ThreadItem>, options?: { queueRemovals?: boolean }) => void;
  subscribe: (listener: (states: TrackedWatchState[]) => void) => () => void;
}

export interface PrWatchOptions {
  buildOpenCodeUrl: (route: string, query: string) => string | URL;
  getOpenCodeAuthHeaders: () => Record<string, string>;
  broadcastUiEvent?: (event: {
    type: 'openchamber:pr-watch.updated';
    properties: { revision: number; sessionID: string; watches: PublicPrWatch[]; watch: PublicPrWatch | null };
  }) => void;
  dataDir: string;
  readSettings?: () => Promise<SettingsDocument | null>;
  readArchiveState?: (sessionID: string) => Promise<'active' | 'archived' | 'unknown'>;
  routeWake?: (sessionID: string, wake: ReturnType<typeof buildWakeMessage>, deliveryKey: string) => Promise<boolean>;
  insideSpace?: boolean;
  fetchImpl?: typeof fetch;
  now?: () => number;
  quietMs?: number;
  cleanupGraceMs?: number;
  retryDelayMs?: (failures: number) => number;
}

export interface PublicPrWatch {
  sessionID: string;
  directory: string;
  url: string;
  number: number;
  title: string;
  status: 'waking' | 'unknown' | 'pending' | 'passed' | 'failed' | 'open';
  startedAt: number;
}

export interface PublicPrWatchSnapshot {
  revision: number;
  watches: PublicPrWatch[];
}

export interface PublicPrWait {
  waitId: string;
  sessionID: string;
  directory: string;
  source: 'pr';
  extension: string;
  title: string;
  label: PublicPrWatch['status'];
  args: { url: string };
  startedAt: number;
  status: 'waking' | 'waiting';
}

export interface PrWatchStartResult {
  watching: PublicPrWatch;
  next: string;
}

export interface PrWatchStopResult {
  watching: PublicPrWatch[];
  stopped: boolean;
}

const GITHUB_PULL = /^\/([^/]+)\/([^/]+)\/pull\/(\d+)(?:\/|$)/;
const GITLAB_MERGE_REQUEST = /^\/(.+)\/([^/]+)\/-\/merge_requests\/(\d+)(?:\/|$)/;

export const parsePullRequestUrl = (value: PrWatchInput['url']) => {
  const parsed = z.string().trim().min(1).safeParse(value);
  const address = parsed.success ? parsed.data : null;
  if (!address || !URL.canParse(address)) return null;
  const url = new URL(address);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const github = GITHUB_PULL.exec(url.pathname);
  if (github) {
    const [, owner, repo, number] = github;
    const item = parseTrackedItem({ provider: 'github', instance: host === 'github.com' ? undefined : host, kind: 'pull', owner, repo, number: Number(number) });
    return isPullItem(item) ? item : null;
  }
  const gitlab = GITLAB_MERGE_REQUEST.exec(url.pathname);
  if (gitlab) {
    const [, owner, repo, number] = gitlab;
    const item = parseTrackedItem({ provider: 'gitlab', instance: url.origin, kind: 'pull', owner, repo, number: Number(number) });
    return isPullItem(item) ? item : null;
  }
  return null;
};

const snapshotOf = (value: TrackedWatchState['state']) => {
  const parsed = pullStateSchema.safeParse(value);
  const state = parsed.success ? parsed.data : null;
  if (!state) return null;
  return {
    snapshot: {
      state: state.state,
      headSha: state.headSha ?? null,
      checks: state.checks?.state ?? null,
      merge: state.mergeableState ?? null,
      activity: state.activity ?? null,
      title: state.title ?? '',
    },
    latestQueueRemoval: state.latestQueueRemoval,
    head: state.head && state.headRepository ? { branch: state.head, repository: state.headRepository } : undefined,
  };
};

type PullRead = NonNullable<ReturnType<typeof snapshotOf>>;

export const changesBetween = (previous: PrWatchSnapshot | null, next: PrWatchSnapshot | null): PrWatchEvent[] => {
  if (!next) return [];
  if (next.state === 'merged') return ['merged'];
  if (next.state === 'closed') return ['closed'];
  if (!previous) return [];
  const events: PrWatchEvent[] = [];
  const newHead = Boolean(previous.headSha && next.headSha && previous.headSha !== next.headSha);
  if (next.checks === 'failure' && (previous.checks !== 'failure' || newHead)) events.push('checks-failed');
  if (next.checks === 'success' && (previous.checks !== 'success' || newHead)) events.push('checks-passed');
  if (next.merge === 'dirty' && previous.merge !== 'dirty') events.push('conflict');
  if (next.merge === 'behind' && previous.merge !== 'behind') events.push('behind');
  if (next.activity !== null && previous.activity !== null && next.activity > previous.activity) events.push('activity');
  return events;
};

const numberOf = (watch: Watch) => z.object({ number: z.number().int().positive() }).safeParse(watch.item).data?.number ?? 0;

const MAX_NAMES = 8;

const cleanNames = (names: string[]) => Array.from(new Set(names.map((name) => name.replace(/[<>\s]+/g, ' ').trim().slice(0, 80)).filter(Boolean)));

const nameList = (names: string[]) => {
  const clean = cleanNames(names);
  if (clean.length === 0) return '';
  const shown = clean.slice(0, MAX_NAMES).join(', ');
  return clean.length > MAX_NAMES ? `${shown} and ${clean.length - MAX_NAMES} more` : shown;
};

const describeEvent = (event: PrWatchEvent, wake: Wake) => {
  if (event === 'queue-removed' && wake.queueRemovalReason) return `${EVENT_TEXT[event]} (${wake.queueRemovalReason})`;
  const names = event === 'checks-failed' ? nameList(wake.failedChecks) : event === 'activity' ? nameList(wake.authors) : '';
  return names ? `${EVENT_TEXT[event]} (${names})` : EVENT_TEXT[event];
};

const buildWakeMessage = (watch: WakingWatch) => {
  const number = numberOf(watch);
  const changes = watch.wake.events.map((event) => describeEvent(event, watch.wake));
  const finished = watch.wake.events.some((event) => event === 'merged' || event === 'closed');
  const next = finished
    ? 'There is nothing more to wait for.'
    : watch.wake.events.includes('unreadable')
      ? UNREADABLE_NEXT
      : 'You are no longer watching it. Read what changed and act on it; call wait.start with source "pr" again when you need to wait for it once more.';
  return {
    text: `<openchamber-pull-request url="${escapeAttribute(watch.url)}" number="${number}">\nPull request #${number}: ${changes.join('; ')}.\n${next}\n</openchamber-pull-request>`,
    description: `Pull request #${number}: ${changes.join(', ')}`,
    metadata: {
      source: PR_WATCH_SOURCE,
      url: watch.url,
      events: watch.wake.events,
      failedChecks: cleanNames(watch.wake.failedChecks),
      authors: cleanNames(watch.wake.authors),
      queueRemovalReason: watch.wake.queueRemovalReason,
    },
  };
};

const statusOf = (watch: Watch): PublicPrWatch['status'] => {
  if (watch.wake) return 'waking';
  if (!watch.last) return 'unknown';
  if (watch.last.checks === 'pending') return 'pending';
  if (watch.last.checks === 'success') return 'passed';
  if (watch.last.checks === 'failure') return 'failed';
  return 'open';
};

const toPublicWatch = (watch: Watch): PublicPrWatch => ({
  sessionID: watch.sessionID,
  directory: watch.directory,
  url: watch.url,
  number: numberOf(watch),
  title: watch.last?.title ?? '',
  status: statusOf(watch),
  startedAt: watch.startedAt,
});

const PR_WAIT_SOURCE = 'pr';
const PR_WAIT = {
  source: PR_WAIT_SOURCE,
  extension: 'OpenChamber',
  title: 'Pull request',
  description: 'Wakes the session when a check fails or every check passes, someone comments or reviews, the branch conflicts or falls behind, GitHub removes it from the merge queue, or it is merged or closed, and ends with a message when the pull request could not be read for 30 minutes. Each pull request is its own wait; starting one again starts it over',
  params: { url: { type: 'string', description: 'Address of a GitHub pull request or GitLab merge request', required: true } },
};

const toPublicWait = (watch: Watch): PublicPrWait => ({
  waitId: watch.url,
  sessionID: watch.sessionID,
  directory: watch.directory,
  source: PR_WAIT_SOURCE,
  extension: PR_WAIT.extension,
  title: [`#${numberOf(watch)}`, watch.last?.title].filter(Boolean).join(' '),
  label: statusOf(watch),
  args: { url: watch.url },
  startedAt: watch.startedAt,
  status: watch.wake ? 'waking' : 'waiting',
});

const keyOf = (watch: Watch) => `${watch.sessionID} ${trackedItemKey(watch.item)}`;

export function createPrWatchRuntime({
  buildOpenCodeUrl,
  getOpenCodeAuthHeaders,
  broadcastUiEvent,
  dataDir,
  readSettings = async () => null,
  readArchiveState = async () => 'active',
  routeWake = async () => false,
  insideSpace = false,
  fetchImpl = fetch,
  now = Date.now,
  quietMs = QUIET_MS,
  cleanupGraceMs = CLEANUP_GRACE_MS,
  retryDelayMs = retryDelay,
}: PrWatchOptions) {
  const filePath = path.join(dataDir, FILE_NAME);
  const watches = new Map<string, Watch>();
  let revision = 0;
  let loadPromise: Promise<void> | null = null;
  let writePromise = Promise.resolve();
  let stopped = false;
  const hub = createHubSubscription();
  let trackedItems: PrWatchTrackedItems | null = null;
  let readers: Readers;
  let readProviderRemote: ReadProviderRemote | undefined;
  let unsubscribeTracked: (() => void) | null = null;
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const delivering = new Set<string>();
  const deferred = new Set<string>();
  const failures = new Map<string, number>();
  const enriching = new Set<Watch>();
  const appliedReadAt = new WeakMap<Watch, number>();
  const readClock = createReadClock<Watch>(now);

  const watchesOf = (sessionID: string) => Array.from(watches.values()).filter((watch) => watch.sessionID === sessionID);
  const hasWake = (sessionID: string) => watchesOf(sessionID).some((watch) => watch.wake);

  const readFile = async () => {
    let raw;
    try {
      raw = await fs.promises.readFile(filePath, 'utf8');
    } catch (error) {
      if (errorCodeSchema.safeParse(error).data?.code === 'ENOENT') return { watches: [], revision: 0 };
      throw error;
    }
    let stored = null;
    try {
      stored = storedFileSchema.safeParse(JSON.parse(raw)).data ?? null;
    } catch {
      stored = null;
    }
    if (!stored) {
      const backup = `${filePath}.corrupt-${now()}`;
      await fs.promises.rename(filePath, backup).catch(() => undefined);
      console.warn(`[pr-watch] file was unreadable and moved to ${backup}`);
      return { watches: [], revision: 0 };
    }
    const restored: Watch[] = [];
    for (const value of stored.watches) {
      const watch = watchSchema.safeParse(value).data ?? null;
      const item = watch && isTrackedItemInput(watch.item) ? parseTrackedItem(watch.item) : null;
      if (watch && isPullItem(item)) restored.push({ ...watch, item });
    }
    return { watches: restored, revision: stored.revision ?? 0 };
  };

  const load = () => {
    if (!loadPromise) {
      loadPromise = readFile()
        .then((stored) => {
          for (const watch of stored.watches) {
            if (watches.has(keyOf(watch))) continue;
            watches.set(keyOf(watch), watch);
            readClock.markRead(watch);
          }
          revision = Math.max(revision, stored.revision, now());
        })
        .catch((error) => {
          loadPromise = null;
          throw error;
        });
    }
    return loadPromise;
  };

  const persist = () => {
    const payload = JSON.stringify({ version: FILE_VERSION, revision, watches: Array.from(watches.values()) });
    const write = writePromise.then(async () => {
      await fs.promises.mkdir(dataDir, { recursive: true });
      const tmpPath = `${filePath}.${process.pid}.tmp`;
      await fs.promises.writeFile(tmpPath, payload, { encoding: 'utf8', mode: 0o600 });
      await fs.promises.rename(tmpPath, filePath);
    });
    writePromise = write.catch((error) => {
      console.warn('[pr-watch] failed to persist watches:', failureMessage(error) ?? error);
    });
    return write;
  };

  const commit = (sessionID: string) => {
    revision += 1;
    const current = watchesOf(sessionID).map(toPublicWatch);
    broadcastUiEvent?.({
      type: 'openchamber:pr-watch.updated',
      properties: { revision, sessionID, watches: current, watch: current.at(-1) ?? null },
    });
    return persist();
  };

  const snapshot = (): PublicPrWatchSnapshot => ({ revision, watches: Array.from(watches.values(), toPublicWatch) });

  const syncInterest = () => {
    if (!trackedItems) return;
    const items = new Map<string, ThreadItem>();
    for (const watch of watches.values()) {
      if (!watch.wake) items.set(trackedItemKey(watch.item), watch.item);
    }
    trackedItems.setServerInterest(INTEREST_OWNER, items, { queueRemovals: true });
  };

  const openCodeRequest = async (fetchPath: string, { method = 'GET', body }: { method?: 'GET' | 'POST'; body?: ReturnType<typeof buildWakeMessage> & { id: string; delivery: 'steer'; resume: true } } = {}) => {
    const headers: OpenCodeRequestHeaders = { Accept: 'application/json', ...getOpenCodeAuthHeaders() };
    const init: RequestInit = { method, headers, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) };
    if (body) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const response = await fetchImpl(buildOpenCodeUrl(fetchPath, ''), init);
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw httpError(`OpenCode ${method} ${fetchPath} failed with ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`, response.status);
    }
    assertOpenCodeApiResponse(response, `OpenCode ${method} ${fetchPath}`);
    return unwrapOpenCodeResponse(await response.json().catch(() => null));
  };


  const clearTimer = (sessionID: string) => {
    const timer = timers.get(sessionID);
    if (timer) clearTimeout(timer);
    timers.delete(sessionID);
  };

  const readyAt = (watch: Watch) => watch.wake?.notBefore ?? 0;

  const arm = (sessionID: string, minimumDelayMs = quietMs) => {
    if (stopped || !hasWake(sessionID) || !hub.isConnected()) return;
    const due = Math.min(...watchesOf(sessionID).filter((watch) => watch.wake).map(readyAt));
    const delayMs = Math.max(minimumDelayMs, due - now());
    clearTimer(sessionID);
    const timer = setTimeout(() => {
      timers.delete(sessionID);
      deliver(sessionID).catch((error) => console.warn('[pr-watch] wake failed:', failureMessage(error) ?? error));
    }, Math.max(0, delayMs));
    timer.unref?.();
    timers.set(sessionID, timer);
  };

  const isCurrent = (watch: Watch) => !stopped && watches.get(keyOf(watch)) === watch;

  const drop = async (...ending: Watch[]) => {
    const current = ending.filter(isCurrent);
    const first = current[0];
    if (!first) return;
    const { sessionID } = first;
    for (const watch of current) {
      watches.delete(keyOf(watch));
      failures.delete(keyOf(watch));
    }
    if (!hasWake(sessionID)) clearTimer(sessionID);
    else if (!timers.has(sessionID)) arm(sessionID);
    syncInterest();
    await commit(sessionID);
  };

  const retry = (watch: Watch, cause: unknown) => {
    if (stopped || !hub.isConnected() || !isCurrent(watch)) return undefined;
    const count = (failures.get(keyOf(watch)) ?? 0) + 1;
    failures.set(keyOf(watch), count);
    if (count >= MAX_DELIVERY_FAILURES) {
      console.warn(`[pr-watch] giving up waking ${watch.sessionID}: ${cause}`);
      return drop(watch);
    }
    arm(watch.sessionID, retryDelayMs(count));
    return undefined;
  };

  async function deliver(sessionID: string) {
    if (stopped || !hub.isConnected()) return;
    if (delivering.has(sessionID)) {
      deferred.add(sessionID);
      return;
    }
    const waking = watchesOf(sessionID).filter((entry): entry is WakingWatch => Boolean(entry.wake && !enriching.has(entry)));
    const watch = waking.find((entry) => readyAt(entry) <= now());
    if (!watch) {
      if (waking.length > 0) arm(sessionID);
      return;
    }
    delivering.add(sessionID);
    try {
      await attemptWake(watch);
    } finally {
      delivering.delete(sessionID);
      if (deferred.delete(sessionID)) arm(sessionID);
    }
  }

  async function attemptWake(watch: WakingWatch) {
    const { sessionID } = watch;
    const archive = await readArchiveState(sessionID).catch(() => 'unknown');
    if (!isCurrent(watch)) return undefined;
    if (archive !== 'active') return archive === 'archived' ? drop(...watchesOf(sessionID)) : retry(watch, 'could not read whether the session is archived');
    try {
      if (await routeWake(sessionID, buildWakeMessage(watch), `${keyOf(watch)}@${watch.startedAt}`)) return drop(watch);
    } catch (error) {
      return retry(watch, failureMessage(error) ?? String(error));
    }
    if (!watch.wake.messageID) {
      watch.wake.messageID = createMessageId(now());
      await persist();
      if (!isCurrent(watch)) return undefined;
    }
    try {
      await openCodeRequest(`/api/session/${encodeURIComponent(sessionID)}/synthetic`, {
        method: 'POST',
        body: { id: watch.wake.messageID, ...buildWakeMessage(watch), delivery: 'steer', resume: true },
      });
    } catch (error) {
      const status = hasHttpStatus(error) ? error.status : undefined;
      if (status !== 409 && status !== 404) return retry(watch, failureMessage(error) ?? String(error));
    }
    return drop(watch);
  }

  async function addDetails(watch: Watch, newActivity: number) {
    const { item } = watch;
    const result = await readers.sourceControl({
      provider: item.provider,
      instance: threadInstance(item),
      accountId: null,
      pulls: [{ owner: item.owner, repo: item.repo, number: item.number }],
      issues: [],
      details: true,
    }).catch(() => null);
    const summary = result?.status === 'ok' ? (result.pulls ?? []).find((pull: PullSummaryReference | null) => pull?.number === item.number) : null;
    const details = detailsSchema.safeParse(summary).data ?? null;
    if (!details || !isCurrent(watch) || !watch.wake || watch.wake.messageID) return;
    if (watch.wake.events.includes('checks-failed')) watch.wake.failedChecks = details.failedChecks;
    if (watch.wake.events.includes('activity')) {
      watch.wake.authors = details.recentActivity.slice(0, Math.max(1, newActivity)).map((entry) => entry.author);
    }
    await persist().catch(() => undefined);
  }

  const applySnapshot = async (watch: Watch, { snapshot: next, latestQueueRemoval, head }: PullRead, requestedAt: number) => {
    if (watch.wake || !isCurrent(watch)) return;
    if (requestedAt < (appliedReadAt.get(watch) ?? watch.baselineAt)) return;
    appliedReadAt.set(watch, requestedAt);
    const events = changesBetween(watch.last, next);
    const removal = watch.item.provider === 'github' && next.state === 'open' && latestQueueRemoval !== undefined
      ? observeQueueRemoval(watch.queueRemoval, latestQueueRemoval, watch.baselineAt || watch.startedAt)
      : null;
    if (removal?.removed) events.push('queue-removed');
    if (removal?.degraded) {
      console.warn(`[pr-watch] pull request #${watch.item.number}: a merge queue removal stamped within a second of the watch start, with no timeline read before it, is taken as history and does not wake the session`);
    }
    if (events.length === 0 && !removal && JSON.stringify(next) === JSON.stringify(watch.last)) return;
    const newActivity = (next.activity ?? 0) - (watch.last?.activity ?? 0);
    watch.last = next;
    if (removal) watch.queueRemoval = removal.state;
    if (events.length === 0) return commit(watch.sessionID);
    let notBefore: number | undefined;
    if (events.includes('merged')) {
      const mayArchive = await cleanupMayArchive({ readSettings, head, directory: watch.directory, provider: watch.item.provider, instance: threadInstance(watch.item), readProviderRemote });
      if (!isCurrent(watch)) return;
      if (mayArchive) notBefore = now() + cleanupGraceMs;
    }
    watch.wake = { events, messageID: null, failedChecks: [], authors: [], queueRemovalReason: removal?.reason, notBefore };
    const withDetails = events.includes('checks-failed') || events.includes('activity');
    if (withDetails) enriching.add(watch);
    try {
      syncInterest();
      await commit(watch.sessionID);
      if (withDetails) await addDetails(watch, newActivity);
    } finally {
      enriching.delete(watch);
    }
    arm(watch.sessionID, 0);
  };

  const onStatesChanged = (states: TrackedWatchState[]) => {
    void (async () => {
      for (const { key, state, requestedAt = 0 } of states) {
        const read = snapshotOf(state);
        if (!read) continue;
        for (const watch of Array.from(watches.values())) {
          if (trackedItemKey(watch.item) !== key) continue;
          readClock.markRead(watch);
          await applySnapshot(watch, read, requestedAt);
        }
      }
    })().catch((error) => console.warn('[pr-watch] could not apply a change:', failureMessage(error) ?? error));
  };

  const endUnreadable = async () => {
    for (const watch of Array.from(watches.values())) {
      if (!isCurrent(watch) || watch.wake || !readClock.isUnreadable(watch)) continue;
      console.warn(`[pr-watch] pull request #${watch.item.number} could not be read for ${UNREADABLE_LIMIT_MINUTES} minutes; telling the session and ending its wait`);
      watch.wake = { events: ['unreadable'], messageID: null, failedChecks: [], authors: [] };
      syncInterest();
      await commit(watch.sessionID);
      arm(watch.sessionID, 0);
    }
  };

  const watch = async ({ sessionID: rawSessionID, directory, url }: PrWatchInput): Promise<PrWatchStartResult> => {
    if (insideSpace) throw httpError('Watching a pull request is not available inside an isolated space', 400);
    const parsedSessionID = sessionIdSchema.safeParse(rawSessionID);
    const sessionID = parsedSessionID.success ? parsedSessionID.data : null;
    if (!sessionID) throw httpError('pr.watch must be called from a session', 400);
    if (!directory) throw httpError('The session\'s directory is unknown', 400);
    const item = parsePullRequestUrl(url);
    if (!item) throw httpError('url must be the address of a GitHub pull request or a GitLab merge request', 400);
    if (!trackedItems || !readers) throw httpError('Pull request status is not available on this server yet', 503);
    await load();

    let last: PrWatchSnapshot | null = null;
    let latestQueueRemoval: z.infer<typeof latestQueueRemovalSchema>;
    const baselineAt = now();
    try {
      const result = await readers.sourceControl({
        provider: item.provider,
        instance: threadInstance(item),
        accountId: null,
        pulls: [{ owner: item.owner, repo: item.repo, number: item.number, queueRemoval: true }],
        issues: [],
      });
      if (result?.status === 'disconnected') {
        throw httpError(`OpenChamber has no ${item.provider === 'gitlab' ? 'GitLab' : 'GitHub'} account connected for ${threadInstance(item)}, so it cannot follow this pull request`, 400);
      }
      if (result?.status === 'ok') {
        const summary = (result.pulls ?? []).find((pull: PullSummaryReference | null) => pull?.number === item.number);
        if (!summary) throw httpError('The pull request could not be read: it does not exist, or the connected account cannot see it', 404);
        const read = snapshotOf(summary);
        last = read?.snapshot ?? null;
        if (item.provider === 'github') latestQueueRemoval = read?.latestQueueRemoval;
      }
    } catch (error) {
      if (hasHttpStatus(error)) throw error;
    }
    if (last?.state === 'merged' || last?.state === 'closed') {
      throw httpError(`The pull request is already ${last.state}: there is nothing to wait for`, 409);
    }

    const record: Watch = { sessionID, directory, url: String(url).trim(), item, startedAt: now(), baselineAt, last, wake: null };
    const key = keyOf(record);
    if (item.provider === 'github') {
      record.queueRemoval = armQueueRemoval(watches.get(key)?.queueRemoval, latestQueueRemoval, baselineAt);
    }
    watches.delete(key);
    failures.delete(key);
    watches.set(key, record);
    if (!hasWake(sessionID)) clearTimer(sessionID);
    if (watches.size > MAX_WATCHES) {
      const oldest = Array.from(watches.values()).sort((left, right) => left.startedAt - right.startedAt)[0];
      if (oldest && oldest !== record) watches.delete(keyOf(oldest));
    }
    syncInterest();
    await commit(sessionID);
    return {
      watching: toPublicWatch(record),
      next: 'A message arrives in this session when a check fails, every check passes, someone comments or reviews, the branch conflicts or falls behind, GitHub removes it from the merge queue, or the pull request is merged or closed. One also arrives, ending the wait, when OpenChamber could not read the pull request for 30 minutes.',
    };
  };

  const unwatch = async (rawSessionID: PrWatchInput['sessionID'], url?: PrWatchInput['url']): Promise<PrWatchStopResult> => {
    const parsedSessionID = sessionIdSchema.safeParse(rawSessionID);
    const sessionID = parsedSessionID.success ? parsedSessionID.data : null;
    if (!sessionID) throw httpError('sessionID is invalid', 400);
    const every = url === undefined;
    const item = every ? null : parsePullRequestUrl(url);
    if (!every && !item) throw httpError('url must be the address of a GitHub pull request or a GitLab merge request', 400);
    await load();
    const ending = watchesOf(sessionID).filter((watch) => every || (item !== null && trackedItemKey(watch.item) === trackedItemKey(item)));
    await drop(...ending);
    return { watching: watchesOf(sessionID).map(toPublicWatch), stopped: ending.length > 0 };
  };

  const waitSource = () => (insideSpace ? null : { ...PR_WAIT, params: { ...PR_WAIT.params } });
  const listWaits = async (sessionID: string) => {
    await load();
    return watchesOf(sessionID).map(toPublicWait);
  };

  const processPayload = (payload: TrackedWatchState['state']) => {
    if (stopped) return;
    const deleted = deletedEventSchema.safeParse(payload).data ?? null;
    if (deleted) {
      void drop(...watchesOf(deleted.properties.sessionID)).catch(() => undefined);
      return;
    }
    const status = statusEventSchema.safeParse(payload).data ?? null;
    if (!status || status.properties.status.type !== 'idle') return;
    if (hasWake(status.properties.sessionID)) arm(status.properties.sessionID);
  };

  const attach = ({ trackedItems: service, readers: itemReaders, readProviderRemote: remoteReader }: { trackedItems: PrWatchTrackedItems; readers: Readers; readProviderRemote?: ReadProviderRemote | undefined }) => {
    trackedItems = service;
    readers = itemReaders;
    readProviderRemote = remoteReader;
    unsubscribeTracked?.();
    unsubscribeTracked = service.subscribe(onStatesChanged);
    void load().then(syncInterest).catch(() => undefined);
  };

  const armAllWaking = (minimumDelayMs = quietMs) => {
    if (stopped || !hub.isConnected()) return;
    for (const sessionID of new Set(Array.from(watches.values()).filter((entry) => entry.wake).map((entry) => entry.sessionID))) arm(sessionID, minimumDelayMs);
  };

  const start = (globalEventHub?: PrWatchEventHub | null) => {
    const unsubscribe = hub.attach(globalEventHub, {
      onPayload: processPayload,
      onConnect: () => { failures.clear(); armAllWaking(0); },
    });
    void load().then(() => { syncInterest(); armAllWaking(); }).catch((error) => console.warn('[pr-watch] failed to load watches:', failureMessage(error) ?? error));
    readClock.start(endUnreadable);
    return unsubscribe;
  };

  const stop = () => {
    stopped = true;
    readClock.stop();
    hub.stop();
    unsubscribeTracked?.();
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
  };

  return {
    load,
    snapshot,
    watch,
    unwatch,
    waitSource,
    listWaits,
    attach,
    processPayload,
    start,
    stop,
    flush: () => writePromise,
  };
}
