
import { z } from 'zod';

import { sessionWalkParentId } from '../session-lineage.js';
import { unwrapOpenCodeResponse } from './response-envelope.js';
import type { JsonValue } from '../shared/json-values.js';
import { isRecord, isString } from '../shared/object-guards.js';

export type SessionReadFetch = (url: string | URL, init?: RequestInit) => Promise<Response>;

export interface SessionActivityOptions {
  buildOpenCodeUrl(route: string, directory: string): string | URL;
  getOpenCodeAuthHeaders(): Record<string, string>;
  timeoutMs?: number;
  fetchImpl?: SessionReadFetch;
  signal?: AbortSignal | undefined;
}

export interface RunningSessionShell {
  sessionID: string;
  command: string;
  startedAt: number;
}

export interface RunningSessionJob {
  id: string;
  kind: string;
  sessionID: string;
  command: string | undefined;
  childSessionID?: string | undefined;
  startedAt: number;
}

export interface SessionJob extends RunningSessionJob {
  status: string;
  title?: string | undefined;
}

export interface SubagentLink {
  parentID: string | null;
  title: string;
  directory?: string | undefined;
}

export type SessionActivityProbe = ReturnType<typeof createSessionActivityProbe>;
export type ActiveSessionStatuses = NonNullable<Awaited<ReturnType<SessionActivityProbe['fetchActiveSessionStatuses']>>>;

const hasTag = (value: unknown): value is { _tag?: unknown } => value != null;
const isSubagentJob = (job: RunningSessionJob): job is RunningSessionJob & { childSessionID: string } => job.kind === 'subagent' && Boolean(job.childSessionID);

const IMAGE_JOB_LIFETIME_MS = 31 * 60 * 1000;
const MAX_SUBAGENT_DEPTH = 8;
const sessionLineageSchema = z.object({
  id: z.string().min(1),
  parentID: z.string().min(1).nullish(),
  metadata: z.unknown().optional(),
});
const subagentLinkSchema = z.object({ parentID: z.string().min(1).nullish(), title: z.string().nullish(), location: z.object({ directory: z.string() }).nullish() });
const runningShellsSchema = z.array(z.object({
  status: z.string(),
  command: z.string(),
  metadata: z.record(z.string(), z.unknown()).nullish(),
  time: z.object({ started: z.number() }),
}));
const backgroundJobsSchema = z.array(z.object({
  id: z.string(),
  kind: z.string(),
  sessionID: z.string(),
  status: z.string(),
  title: z.string().optional(),
  command: z.string().optional(),
  childSessionID: z.string().optional(),
  time: z.object({ started: z.number() }),
}));

export const isRunningJob = (job: Pick<SessionJob, 'kind' | 'status' | 'startedAt'>, now: number) =>
  job.status === 'running' && (job.kind !== 'image' || now - job.startedAt <= IMAGE_JOB_LIFETIME_MS);

export const createSessionActivityProbe = ({ buildOpenCodeUrl, getOpenCodeAuthHeaders, timeoutMs = 10_000, fetchImpl = fetch, signal: parentSignal }: SessionActivityOptions) => {
  const requestSignal = () => {
    const timeout = AbortSignal.timeout(timeoutMs);
    return parentSignal ? AbortSignal.any([parentSignal, timeout]) : timeout;
  };
  const openCodeGet = async (fetchPath: string, query?: Record<string, string>, signal = requestSignal()) => {
    const base = buildOpenCodeUrl(fetchPath, '');
    const search = new URLSearchParams(query || {}).toString();
    const response = await fetchImpl(search ? `${base}?${search}` : base, {
      method: 'GET',
      headers: { Accept: 'application/json', ...getOpenCodeAuthHeaders() },
      signal,
    });
    if (!response.ok) {
      throw new Error(`OpenCode GET ${fetchPath} failed with ${response.status}`);
    }
    const body: JsonValue = await response.json().catch(() => null);
    return unwrapOpenCodeResponse(body);
  };

  const fetchActiveSessionStatuses = async () => {
    const statuses = await openCodeGet('/api/session/active').catch(() => null);
    return isRecord(statuses) ? statuses : null;
  };

  const hasWorkingWithinDepth = async (sessionId: string, statuses: NonNullable<Awaited<ReturnType<typeof fetchActiveSessionStatuses>>>, maxDepth: number, directOnly = false) => {
    const parents = new Map<string, { id: string | null; viaWorkflowLink: boolean } | undefined>();
    const signal = requestSignal();
    let unknown = false;
    for (const activeId of Object.keys(statuses)) {
      if (activeId === sessionId) continue;
      let current: string | null = activeId;
      const visited = new Set<string>();
      for (let depth = 0; current && depth < maxDepth; depth += 1) {
        if (signal.aborted) return null;
        if (visited.has(current)) {
          unknown = true;
          break;
        }
        visited.add(current);
        if (!parents.has(current)) {
          const body = await openCodeGet(`/api/session/${encodeURIComponent(current)}`, undefined, signal).catch(() => null);
          const parsed = sessionLineageSchema.safeParse(body);
          parents.set(current, parsed.success && parsed.data.id === current
            ? { id: sessionWalkParentId(parsed.data), viaWorkflowLink: !parsed.data.parentID && sessionWalkParentId(parsed.data) !== null }
            : undefined);
        }
        const parent = parents.get(current);
        if (parent === undefined) {
          unknown = true;
          break;
        }
        if (parent.id === sessionId) {
          if (!directOnly || depth === 0 || parent.viaWorkflowLink) return true;
          break;
        }
        current = parent.id;
      }
    }
    return unknown ? null : false;
  };

  const fetchRunningShells = async (directory: string): Promise<RunningSessionShell[] | null> => {
    const base = buildOpenCodeUrl('/api/shell', '');
    const response = await fetchImpl(base, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'x-opencode-directory': encodeURIComponent(directory),
        ...getOpenCodeAuthHeaders(),
      },
      signal: requestSignal(),
    }).catch(() => null);
    if (!response?.ok) return null;
    const parsed = runningShellsSchema.safeParse(unwrapOpenCodeResponse(await response.json().catch(() => null)));
    if (!parsed.success) return null;
    return parsed.data.flatMap((shell) => {
      const owner = shell.metadata?.sessionID;
      if (shell.status !== 'running' || !isString(owner) || !owner) return [];
      return [{ sessionID: owner, command: shell.command, startedAt: shell.time.started }];
    });
  };

  const fetchBackgroundJobsByQuery = async (search: URLSearchParams): Promise<SessionJob[] | null | undefined> => {
    const base = buildOpenCodeUrl('/api/experimental/job', '');
    const response = await fetchImpl(`${base}?${search}`, {
      method: 'GET',
      headers: { Accept: 'application/json', ...getOpenCodeAuthHeaders() },
      signal: requestSignal(),
    }).catch(() => null);
    if (!response) return null;
    const body: JsonValue = await response.json().catch(() => null);
    if (response.status === 404 && !(hasTag(body) ? body._tag : undefined)) return undefined;
    if (!response.ok) return null;
    const parsed = backgroundJobsSchema.safeParse(unwrapOpenCodeResponse(body));
    if (!parsed.success) return null;
    return parsed.data.map((job) => ({ id: job.id, kind: job.kind, status: job.status, title: job.title, sessionID: job.sessionID, command: job.command, childSessionID: job.childSessionID, startedAt: job.time.started }));
  };

  const runningOnly = async (jobs: SessionJob[] | null | undefined): Promise<RunningSessionJob[] | null | undefined> => {
    if (!jobs) return jobs;
    const now = Date.now();
    const running = jobs
      .filter((job) => isRunningJob(job, now))
      .map(({ id, kind, sessionID, command, childSessionID, startedAt }) => ({ id, kind, sessionID, command, childSessionID, startedAt }));
    if (!running.some(isSubagentJob)) return running;
    const statuses = await fetchActiveSessionStatuses();
    if (!statuses) return null;
    return running.filter((job) => !isSubagentJob(job) || Boolean(statuses[job.childSessionID]));
  };

  const fetchRunningBackgroundJobs = async (sessionId: string): Promise<RunningSessionJob[] | null | undefined> =>
    await runningOnly(await fetchBackgroundJobsByQuery(new URLSearchParams({ sessionID: sessionId, descendants: 'true', status: 'running' })));

  const fetchBackgroundJobs = (sessionId: string): Promise<SessionJob[] | null | undefined> =>
    fetchBackgroundJobsByQuery(new URLSearchParams({ sessionID: sessionId, descendants: 'true' }));

  const fetchSubagentLink = async (sessionId: string): Promise<SubagentLink | null | undefined> => {
    const response = await fetchImpl(buildOpenCodeUrl(`/api/session/${encodeURIComponent(sessionId)}`, ''), {
      method: 'GET',
      headers: { Accept: 'application/json', ...getOpenCodeAuthHeaders() },
      signal: requestSignal(),
    }).catch(() => null);
    if (response?.status === 404) return undefined;
    if (!response?.ok) return null;
    const parsed = subagentLinkSchema.safeParse(unwrapOpenCodeResponse(await response.json().catch(() => null)));
    return parsed.success ? { parentID: parsed.data.parentID ?? null, title: parsed.data.title ?? '', directory: parsed.data.location?.directory } : null;
  };

  const fetchAllRunningBackgroundJobs = async ({ includeSubagents = true } = {}): Promise<RunningSessionJob[] | null | undefined> => {
    const jobs = await fetchBackgroundJobsByQuery(new URLSearchParams({ status: 'running' }));
    return runningOnly(includeSubagents ? jobs : jobs?.filter(({ kind }) => kind !== 'subagent') ?? jobs);
  };

  return {
    fetchActiveSessionStatuses,
    hasWorkingChildren: (sessionId: string, statuses: NonNullable<Awaited<ReturnType<typeof fetchActiveSessionStatuses>>>) => hasWorkingWithinDepth(sessionId, statuses, MAX_SUBAGENT_DEPTH, true),
    hasWorkingDescendants: (sessionId: string, statuses: NonNullable<Awaited<ReturnType<typeof fetchActiveSessionStatuses>>>) => hasWorkingWithinDepth(sessionId, statuses, MAX_SUBAGENT_DEPTH),
    fetchRunningShells,
    fetchRunningBackgroundJobs,
    fetchBackgroundJobs,
    fetchSubagentLink,
    fetchAllRunningBackgroundJobs,
  };
};
