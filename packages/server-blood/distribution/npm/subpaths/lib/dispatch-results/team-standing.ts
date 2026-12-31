import { z } from 'zod';
import { binding } from '../../native.js';
import type { AgentStanding, createTeamStanding as Create } from '../../../contracts/lib/dispatch-results/team-standing.js';
export type { AgentStanding, ReadTeam, LeadReportSources } from '../../../contracts/lib/dispatch-results/team-standing.js';

type Options = Parameters<typeof Create>[0];
type Entry = NonNullable<ReturnType<Options['entries']['get']>>;
const local = binding<(rows: Entry[], owner: string, running: NonNullable<Awaited<ReturnType<Options['readRunning']>>>,
  unsettled: Options['isUnsettled']) => AgentStanding[]>('dispatch.standing');
const prompt = z.object({ type: z.literal('user') });
export const createTeamStanding: typeof Create = options => {
  const { entries, load, readRunning, readRemoteTeam, readInbox, isUnsettled, isStopped, watchReports } = options;
  watchReports?.observeSessions(async owner => {
    await load();
    const [running, remote] = await Promise.all([readRunning(), readRemoteTeam(owner)]);
    if (!running || !remote) return null;
    const rows = local([...entries.values()], owner, running, isUnsettled);
    if (isStopped()) return null;
    const all = [...rows, ...remote];
    if (all.some(agent => agent.state === 'working')) return true;
    const inboxes = await Promise.all(rows.map(async agent => readInbox(agent.sessionId)));
    if (inboxes.includes(null) || isStopped()) return null;
    return inboxes.some(inbox => inbox?.some(item => prompt.safeParse(item).success))
      || all.some(agent => agent.state !== 'stopped' && !agent.wait?.escalated);
  });
  return { checkTeam: owner => watchReports?.check(owner) };
};
