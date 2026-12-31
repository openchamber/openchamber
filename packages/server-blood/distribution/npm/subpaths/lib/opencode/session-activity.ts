import { z } from 'zod';
import { binding } from '../../native.js';
import { sessionWalkLink, type SessionWalkLink } from '../session-lineage.js';
import { isRecord, isString } from '../shared/object-guards.js';
import { unwrapOpenCodeResponse } from './response-envelope.js';
import type { JsonValue } from '../shared/json-values.js';
import type * as API from '../../../contracts/lib/opencode/session-activity.js';
export type * from '../../../contracts/lib/opencode/session-activity.js';

const text = z.string();
const time = z.object({ started: z.number() });
const shells = z.array(z.object({ status: text, command: text, time, metadata: z.record(text, z.unknown()).nullish() }));
const jobs = z.array(z.object({
  id: text, kind: text, sessionID: text, status: text, time,
  title: text.optional(), command: text.optional(), childSessionID: text.optional(),
}));
const link = z.object({ parentID: text.min(1).nullish(), title: text.nullish(), location: z.object({ directory: text }).nullish() });
type Walk = {
  id: string; active: IterableIterator<string>; parents: Map<string, SessionWalkLink | undefined>;
  visited: Set<string>; signal: AbortSignal; direct: boolean; current?: string; unknown?: boolean;
};
const step = binding<(state: Walk) => string | boolean | null>('core.probeWalk');
const project = binding<{
  (mode: 'shell', rows: z.infer<typeof shells>): API.RunningSessionShell[];
  (mode: 'jobs', rows: z.infer<typeof jobs>): API.SessionJob[];
  (mode: 'running', rows: API.SessionJob[], now: number, subagents: boolean): { check: boolean; jobs: API.RunningSessionJob[] };
  (mode: 'active', rows: API.RunningSessionJob[], statuses: API.ActiveSessionStatuses): API.RunningSessionJob[];
}>('core.probeJobs');
export const isRunningJob = binding<typeof API.isRunningJob>('core.runningJob');
export const createSessionActivityProbe: typeof API.createSessionActivityProbe = ({
  buildOpenCodeUrl, getOpenCodeAuthHeaders, timeoutMs = 10000, fetchImpl = fetch, signal: parent, knownWalkLink,
}) => {
  function requestSignal() {
    const timeout = AbortSignal.timeout(timeoutMs);
    return parent ? AbortSignal.any([parent, timeout]) : timeout;
  }
  function read(route: string, search?: URLSearchParams, directory?: string, signal = requestSignal()) {
    const url = buildOpenCodeUrl(route, '');
    const headers = directory === undefined ? { Accept: 'application/json', ...getOpenCodeAuthHeaders() }
      : { Accept: 'application/json', 'x-opencode-directory': encodeURIComponent(directory), ...getOpenCodeAuthHeaders() };
    return fetchImpl(search ? `${url}?${search}` : url, { method: 'GET', headers, signal });
  }
  async function body(response: Response) {
    return unwrapOpenCodeResponse(await response.json().catch(() => null));
  }
  async function get(route: string, signal?: AbortSignal) {
    try {
      const response = await read(route, undefined, undefined, signal);
      return response.ok ? await body(response) : null;
    } catch { return null; }
  }
  const fetchActiveSessionStatuses: API.SessionActivityProbe['fetchActiveSessionStatuses'] = async () => {
    const data = await get('/api/session/active');
    return isRecord(data) ? data : null;
  };
  async function walk(id: string, statuses: API.ActiveSessionStatuses, direct: boolean) {
    const state: Walk = {
      id, direct, active: Object.keys(statuses).values(), signal: requestSignal(), parents: new Map(), visited: new Set(),
    };
    for (;;) {
      const next = step(state);
      if (!isString(next)) return next;
      const known = knownWalkLink?.(next);
      state.parents.set(next, known ?? sessionWalkLink(await get(`/api/session/${encodeURIComponent(next)}`, state.signal), next));
    }
  }
  async function query(search: URLSearchParams) {
    const response = await read('/api/experimental/job', search).catch(() => null);
    if (!response) return null;
    const raw: JsonValue = await response.json().catch(() => null);
    if (response.status === 404 && !(isRecord(raw) && raw._tag)) return undefined;
    if (!response.ok) return null;
    const rows = jobs.safeParse(unwrapOpenCodeResponse(raw)).data;
    return rows ? project('jobs', rows) : null;
  }
  async function running(search: URLSearchParams, includeSubagents: boolean) {
    const rows = await query(search);
    if (!rows) return rows;
    const result = project('running', rows, Date.now(), includeSubagents);
    if (!result.check) return result.jobs;
    const statuses = await fetchActiveSessionStatuses();
    return statuses ? project('active', result.jobs, statuses) : null;
  }
  return {
    fetchActiveSessionStatuses,
    hasWorkingChildren: (id, statuses) => walk(id, statuses, true),
    hasWorkingDescendants: (id, statuses) => walk(id, statuses, false),
    async fetchRunningShells(directory) {
      const response = await read('/api/shell', undefined, directory).catch(() => null);
      if (!response?.ok) return null;
      const rows = shells.safeParse(await body(response)).data;
      return rows ? project('shell', rows) : null;
    },
    fetchRunningBackgroundJobs: sessionID => running(new URLSearchParams({ sessionID, descendants: 'true', status: 'running' }), true),
    fetchBackgroundJobs: sessionID => query(new URLSearchParams({ sessionID, descendants: 'true' })),
    async fetchSubagentLink(id) {
      const response = await read(`/api/session/${encodeURIComponent(id)}`).catch(() => null);
      if (response?.status === 404) return undefined;
      if (!response?.ok) return null;
      const row = link.safeParse(await body(response)).data;
      return row ? { parentID: row.parentID ?? null, title: row.title ?? '', directory: row.location?.directory } : null;
    },
    fetchAllRunningBackgroundJobs: ({ includeSubagents = true } = {}) => running(new URLSearchParams({ status: 'running' }), includeSubagents),
  };
};
