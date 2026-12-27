import { z } from 'zod';
import type { SessionActivityProbe } from '../opencode/session-activity.js';
import type { WatchReports } from '../watch/contracts.js';
import type { WaitNote } from './report.js';
import type { DispatchEntry } from './runtime.js';
import { firstEstimate, minutesSince } from './status-delivery.js';
import { hasSettled } from './store.js';

export interface AgentStanding {
  sessionId: string;
  machine?: string | undefined;
  state: 'working' | 'waiting' | 'stopped';
  wait?: Pick<WaitNote, 'since' | 'first' | 'waitingFor' | 'escalated'> | undefined;
}

export type ReadTeam = (parentSessionId: string) => Promise<AgentStanding[] | null>;

export interface LeadReportSources {
  watchReports?: WatchReports;
  readRemoteTeam?: ReadTeam;
}

interface TeamStandingOptions {
  watchReports: WatchReports | undefined;
  readRemoteTeam: ReadTeam;
  entries: ReadonlyMap<string, DispatchEntry>;
  load: () => Promise<void>;
  readRunning: SessionActivityProbe['fetchActiveSessionStatuses'];
  readInbox: (sessionId: string) => Promise<unknown[] | null>;
  isUnsettled: (sessionId: string) => boolean;
  isStopped: () => boolean;
}

const SHOWN = 8;
const promptSchema = z.object({ type: z.literal('user') });

const isWorking = ({ state }: AgentStanding) => state === 'working';

const standingOf = (entry: DispatchEntry, running: boolean, unsettled: boolean): AgentStanding => {
  const { sessionId, episode, promptedAt = 0 } = entry;
  const said = running ? episode?.openTurn !== undefined && episode.openTurn > promptedAt : episode?.openTurn === undefined && hasSettled(entry);
  if (unsettled || !said) return { sessionId, state: 'working' };
  const wait = running ? episode : entry.waiting;
  if (!wait) return { sessionId, state: 'stopped' };
  return { sessionId, state: 'waiting', wait: { since: wait.since, first: firstEstimate(wait), waitingFor: wait.waitingFor, escalated: wait.escalated } };
};

export const createTeamStanding = ({ watchReports, readRemoteTeam, entries, load, readRunning, readInbox, isUnsettled, isStopped }: TeamStandingOptions) => {
  const readStandings = async (parentSessionId: string) => {
    await load();
    const [statuses, remote] = await Promise.all([readRunning(), readRemoteTeam(parentSessionId)]);
    if (!statuses || !remote) return null;
    const local = Array.from(entries.values())
      .filter((entry) => !entry.remoteOwner && entry.parentSessionId === parentSessionId)
      .map((entry) => standingOf(entry, Boolean(statuses[entry.sessionId]), isUnsettled(entry.sessionId)));
    return { local, remote };
  };

  const withInboxes = async ({ local, remote }: NonNullable<Awaited<ReturnType<typeof readStandings>>>) => {
    const inboxes = await Promise.all(local.map(async (agent) => (isWorking(agent) ? [] : readInbox(agent.sessionId))));
    if (inboxes.includes(null)) return null;
    const prompted = local.map((agent, index): AgentStanding => (inboxes[index]?.some((item) => promptSchema.safeParse(item).success)
      ? { sessionId: agent.sessionId, state: 'working' }
      : agent));
    return [...prompted, ...remote];
  };

  const readTeam: ReadTeam = async (parentSessionId) => {
    const standings = await readStandings(parentSessionId);
    return standings && withInboxes(standings);
  };

  const flushWhenNobodyWorks = async (parentSessionId: string) => {
    try {
      if (isStopped() || !watchReports?.pendingChildren(parentSessionId).length) return;
      const standings = await readStandings(parentSessionId);
      if (!standings || [...standings.local, ...standings.remote].some(isWorking)) return;
      const team = await withInboxes(standings);
      if (isStopped() || !team || team.some(isWorking)) return;
      watchReports.flush(parentSessionId, { everyoneStopped: team.every(({ state, wait }) => state === 'stopped' || wait?.escalated) });
    } catch (error) {
      console.warn(`[dispatch-results] could not check whether a session of ${parentSessionId} still works:`, error instanceof Error ? error.message : error);
    }
  };

  return { readTeam, flushWhenNobodyWorks };
};

const listed = (label: string, names: string[]) => {
  if (names.length === 0) return [];
  const more = names.length > SHOWN ? ` and ${names.length - SHOWN} more` : '';
  return [`${label}: ${names.slice(0, SHOWN).join(', ')}${more}.`];
};

export const describeTeam = (team: readonly AgentStanding[], now: number) => {
  if (team.length === 0) return 'This session runs no agents outside its Squads.';
  if (team.every(({ state }) => state === 'stopped')) return 'Every agent this session runs has stopped.';
  const name = ({ sessionId, machine }: AgentStanding) => `${sessionId}${machine ? ` on ${machine}` : ''}`;
  const named = (state: AgentStanding['state']) => team.filter((agent) => agent.state === state).map((agent) => {
    const { wait } = agent;
    if (!wait) return name(agent);
    const waitingFor = wait.waitingFor.length > 80 ? `${wait.waitingFor.slice(0, 79)}…` : wait.waitingFor;
    return `${name(agent)} for ${waitingFor.replace(/\s+/g, ' ')} (${minutesSince(wait.since, now)} min so far, first estimate ${wait.first} min)`;
  });
  const working = listed('Still working', named('working'));
  return [...(working.length > 0 ? working : ['No agent this session runs is working.']), ...listed('Stopped', named('stopped')), ...listed('Waiting', named('waiting'))].join(' ');
};
