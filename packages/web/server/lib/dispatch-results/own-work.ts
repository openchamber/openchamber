import { isRunningJob } from '../opencode/session-activity.js';
import type { SessionActivityProbe, SessionJob, SubagentLink } from '../opencode/session-activity.js';
import type { ShellState, WorkItem } from './bound-wait.js';

export interface OwnWorkSources {
  extensionWaits: { load: () => Promise<void>; snapshot: () => { waits: { waitId: string; sessionID: string; source: string; title?: string | undefined }[] } };
  prWatch: { listWaits: (sessionID: string) => Promise<{ waitId: string; title: string }[]> };
  workflows: { list: (scope: { sessionId: string }) => Promise<{ id: string; name: string; state: string }[]> };
  waitsOnAnswer: (sessionID: string) => boolean;
}

export interface OwnWork {
  running: string[];
  waitsOnAnswer: boolean;
  items: WorkItem[];
  jobs: SessionJob[];
}

interface OwnWorkOptions {
  jobs: Pick<SessionActivityProbe, 'fetchBackgroundJobs' | 'fetchSubagentLink'>;
  sources: (() => OwnWorkSources) | undefined;
  dispatched: (sessionId: string, active: ReadonlySet<string>, answerOwed?: boolean) => string[];
  readShell: (shellId: string, directory: string) => Promise<ShellState | null>;
}

const COMMAND_SHOWN = 120;
const ENDED_RUNS = new Set(['completed', 'failed', 'stopped', 'declined']);

const jobItems = (sessionId: string, running: readonly SessionJob[]): WorkItem[] => running
  .filter((job) => job.sessionID === sessionId && job.kind !== 'subagent')
  .map((job) => ({ kind: job.kind === 'shell' ? 'shell' : 'job', id: job.id, label: job.command ?? job.title ?? job.kind }));

const isLiveNestedSubagent = (job: SessionJob, unfinished: readonly SessionJob[], active: ReadonlySet<string>, seen: ReadonlySet<string> = new Set()): boolean => {
  const child = job.childSessionID;
  if (!child || active.has(child)) return true;
  if (seen.has(child)) return false;
  return unfinished.some((own) => own.sessionID === child && (own.kind !== 'subagent' || isLiveNestedSubagent(own, unfinished, active, new Set([...seen, child]))));
};

export const createOwnWork = ({ jobs, sources, dispatched, readShell }: OwnWorkOptions) => {
  const links = new Map<string, SubagentLink>();

  const workingSubagents = async (sessionId: string, listed: readonly SessionJob[], busy: ReadonlySet<string>) => {
    const rows = new Map(listed.flatMap((job) => (job.kind === 'subagent' && job.childSessionID ? [[job.childSessionID, job]] : [])));
    const linkOf = async (id: string) => {
      const row = rows.get(id);
      if (row) return { parentID: row.sessionID, title: row.title ?? '' };
      const known = links.get(id);
      if (known) return known;
      const link = await jobs.fetchSubagentLink(id);
      if (link) links.set(id, link);
      return link;
    };
    const items = new Map<string, WorkItem>();
    const busyIds: string[] = [];
    let unknown = false;
    await Promise.all([...busy].map(async (id) => {
      const seen = new Set<string>();
      for (let current = id; current !== sessionId && !seen.has(current);) {
        seen.add(current);
        const link = await linkOf(current);
        if (link === null) unknown = true;
        if (!link?.parentID) return;
        if (link.parentID === sessionId) {
          items.set(current, { kind: 'subagent', id: current, label: link.title, alias: rows.get(current)?.id });
          busyIds.push(id);
        }
        current = link.parentID;
      }
    }));
    return unknown ? null : { items: [...items.values()], busyIds };
  };

  const isLostSubagentShell = async (job: SessionJob, sessionId: string) => {
    if (job.kind !== 'shell' || job.sessionID === sessionId) return false;
    const known = links.get(job.sessionID) ?? await jobs.fetchSubagentLink(job.sessionID);
    if (!known?.directory) return false;
    links.set(job.sessionID, known);
    return await readShell(job.id, known.directory) === 'gone';
  };

  const readSources = async (sessionId: string, related: readonly string[]) => {
    if (!sources) return { running: [], items: [], waitsOnAnswer: false };
    const { extensionWaits, prWatch, workflows, waitsOnAnswer } = sources();
    const [pulls, runs] = await Promise.all([prWatch.listWaits(sessionId), workflows.list({ sessionId }), extensionWaits.load()]);
    const waits = extensionWaits.snapshot().waits.filter((wait) => wait.sessionID === sessionId);
    const live = runs.filter(({ state }) => !ENDED_RUNS.has(state));
    return {
      running: [
        ...waits.map(({ source }) => `wait: ${source}`),
        ...pulls.map(({ title }) => `wait: ${title}`),
        ...runs.filter(({ state }) => state === 'running').map(({ name }) => `workflow: ${name}`),
      ],
      items: [
        ...waits.map((wait): WorkItem => ({ kind: 'wait', id: wait.waitId, label: [wait.source, wait.title].filter(Boolean).join(': ') })),
        ...pulls.map((pull): WorkItem => ({ kind: 'wait', id: pull.waitId, label: pull.title })),
        ...live.map((run): WorkItem => ({ kind: 'workflow', id: run.id, label: run.name })),
      ],
      waitsOnAnswer: related.some(waitsOnAnswer) || runs.some(({ state }) => state === 'awaiting-approval' || state === 'waiting'),
    };
  };

  const read = async (sessionId: string, active: ReadonlySet<string>): Promise<OwnWork | null> => {
    const listed = await jobs.fetchBackgroundJobs(sessionId);
    if (!listed) return null;
    const now = Date.now();
    const unfinished = listed.filter((job) => isRunningJob(job, now));
    const lost = await Promise.all(unfinished.map((job) => isLostSubagentShell(job, sessionId)));
    const kept = unfinished.filter((_job, index) => !lost[index]);
    const background = kept.filter((job) => job.kind !== 'subagent' || job.sessionID === sessionId || isLiveNestedSubagent(job, kept, active));
    const children = dispatched(sessionId, active);
    const subagents = await workingSubagents(sessionId, listed, new Set([...active, ...background.map((job) => job.sessionID)]));
    if (!subagents) return null;
    const related = [sessionId, ...children, ...subagents.busyIds, ...background.flatMap((job) => [job.sessionID, job.childSessionID ?? job.sessionID])];
    const others = await readSources(sessionId, related).catch(() => null);
    if (!others) return null;
    const jobLines = background.map(({ kind, command }) => (command ? `${kind}: ${command.replace(/\s+/g, ' ').slice(0, COMMAND_SHOWN)}` : kind));
    const unlisted = subagents.items.filter(({ id }) => !background.some((job) => job.childSessionID === id || (job.sessionID === id && !active.has(id))));
    return {
      running: [...jobLines, ...unlisted.map(({ label }) => `subagent: ${label}`), ...others.running, ...children.map((id) => `session: ${id}`)],
      waitsOnAnswer: others.waitsOnAnswer,
      items: [...jobItems(sessionId, background), ...subagents.items, ...others.items, ...children.map((id): WorkItem => ({ kind: 'session', id, label: '' }))],
      jobs: listed,
    };
  };

  const awaitsWake = async (sessionId: string, active: ReadonlySet<string>) =>
    dispatched(sessionId, active, true).length > 0 || (await readSources(sessionId, [])).running.length > 0;

  return { read, awaitsWake };
};
