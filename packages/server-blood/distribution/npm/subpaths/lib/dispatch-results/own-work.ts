import { binding } from '../../native.js';
import { isRunningJob, type SessionJob, type SubagentLink } from '../opencode/session-activity.js';
import type { OwnWork, OwnWorkSources, createOwnWork as Create } from '../../../contracts/lib/dispatch-results/own-work.js';
export type { OwnWork, OwnWorkSources } from '../../../contracts/lib/dispatch-results/own-work.js';

type Snapshot = {
  sessionId: string;
  active: ReadonlySet<string>;
  listed: SessionJob[];
  background: SessionJob[];
  agents: OwnWork['items'];
  children: string[];
  waits: ReturnType<OwnWorkSources['extensionWaits']['snapshot']>['waits'];
  pulls: Awaited<ReturnType<OwnWorkSources['prWatch']['listWaits']>>;
  runs: Awaited<ReturnType<OwnWorkSources['workflows']['list']>>;
  answer: boolean;
};
const select = binding<(session: string, active: ReadonlySet<string>, jobs: SessionJob[]) => SessionJob[]>('dispatch.background');
const display = (command: string) => command.replace(/\s+/g, ' ').slice(0, 120);
const project = binding<(data: Snapshot, format: typeof display) => OwnWork>('dispatch.work');

export const createOwnWork: typeof Create = ({ jobs, sources, dispatched, readShell }) => {
  const links = new Map<string, SubagentLink>();
  const discover = async (id: string) => {
    const link = links.get(id) ?? await jobs.fetchSubagentLink(id);
    if (link) links.set(id, link);
    return link;
  };
  return {
    async read(sessionId, active) {
      const listed = await jobs.fetchBackgroundJobs(sessionId);
      if (!listed) return null;
      const now = Date.now();
      const pending = listed.filter(job => isRunningJob(job, now));
      const lost = await Promise.all(pending.map(async job => {
        if (job.kind !== 'shell' || job.sessionID === sessionId) return false;
        const link = links.get(job.sessionID) ?? await jobs.fetchSubagentLink(job.sessionID);
        if (!link?.directory) return false;
        links.set(job.sessionID, link);
        return await readShell(job.id, link.directory) === 'gone';
      }));
      const background = select(sessionId, active, pending.filter((_, i) => !lost[i]));
      const children = dispatched(sessionId, active);
      const rows = new Map<string, SessionJob>();
      for (const job of listed) if (job.kind === 'subagent' && job.childSessionID) rows.set(job.childSessionID, job);
      const lookup = async (id: string) => {
        const job = rows.get(id);
        return job ? { parentID: job.sessionID, title: job.title ?? '' } : discover(id);
      };
      const agents = new Map<string, OwnWork['items'][number]>();
      const related = [sessionId, ...children];
      const busy = new Set([...active, ...background.map(job => job.sessionID)]);
      const known = await Promise.all([...busy].map(async id => {
        const seen = new Set<string>();
        let current = id;
        while (current !== sessionId && !seen.has(current)) {
          seen.add(current);
          const link = await lookup(current);
          if (!link?.parentID) return link !== null;
          if (link.parentID === sessionId) {
            agents.set(current, { kind: 'subagent', id: current, label: link.title, alias: rows.get(current)?.id });
            related.push(id);
          }
          current = link.parentID;
        }
        return true;
      }));
      if (known.includes(false)) return null;
      const data: Snapshot = {
        sessionId, active, listed, background, children, agents: [...agents.values()],
        waits: [], pulls: [], runs: [], answer: false,
      };
      if (sources) {
        try {
          const { prWatch, workflows, extensionWaits, waitsOnAnswer } = sources();
          [data.pulls, data.runs] = await Promise.all([
            prWatch.listWaits(sessionId), workflows.list({ sessionId }), extensionWaits.load(),
          ]);
          data.waits = extensionWaits.snapshot().waits;
          for (const job of background) related.push(job.sessionID, job.childSessionID ?? job.sessionID);
          data.answer = related.some(waitsOnAnswer);
        } catch { return null; }
      }
      return project(data, display);
    },
  };
};
