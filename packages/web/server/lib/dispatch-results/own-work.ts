import { isRunningJob } from '../opencode/session-activity.js';
import type { SessionActivityProbe, SessionJob } from '../opencode/session-activity.js';
import type { WorkItem } from './bound-wait.js';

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
  jobs: Pick<SessionActivityProbe, 'fetchBackgroundJobs'>;
  sources: (() => OwnWorkSources) | undefined;
  dispatched: (sessionId: string, active: ReadonlySet<string>) => string[];
}

const COMMAND_SHOWN = 120;
const ENDED_RUNS = new Set(['completed', 'failed', 'stopped', 'declined']);

const jobItems = (sessionId: string, jobs: readonly SessionJob[], active: ReadonlySet<string>): WorkItem[] => {
  const now = Date.now();
  const running = jobs.filter((job) => isRunningJob(job, now));
  return jobs.flatMap((job): WorkItem[] => {
    if (job.sessionID !== sessionId) return [];
    if (job.kind === 'subagent') {
      const child = job.childSessionID;
      const live = child && (active.has(child) || running.some((owned) => owned.sessionID === child));
      return live ? [{ kind: 'subagent', id: child, label: job.title ?? '', alias: job.id }] : [];
    }
    if (!running.includes(job)) return [];
    return [{ kind: job.kind === 'shell' ? 'shell' : 'job', id: job.id, label: job.command ?? job.title ?? job.kind }];
  });
};

export const createOwnWork = ({ jobs, sources, dispatched }: OwnWorkOptions) => {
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
    const background = listed.filter((job) => isRunningJob(job, now));
    const children = dispatched(sessionId, active);
    const related = [sessionId, ...children, ...background.flatMap((job) => [job.sessionID, job.childSessionID ?? job.sessionID])];
    const others = await readSources(sessionId, related).catch(() => null);
    if (!others) return null;
    const jobLines = background.map(({ kind, command }) => (command ? `${kind}: ${command.replace(/\s+/g, ' ').slice(0, COMMAND_SHOWN)}` : kind));
    return {
      running: [...jobLines, ...others.running, ...children.map((id) => `session: ${id}`)],
      waitsOnAnswer: others.waitsOnAnswer,
      items: [...jobItems(sessionId, listed, active), ...others.items, ...children.map((id): WorkItem => ({ kind: 'session', id, label: '' }))],
      jobs: listed,
    };
  };

  return { read };
};
