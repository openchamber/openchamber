import type { SessionActivityProbe } from '../opencode/session-activity.js';
import type { WatchReports } from '../watch/contracts.js';
import type { WaitNote } from './report.js';
import type { DispatchEntry } from './runtime.js';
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
export declare const createTeamStanding: ({ watchReports, readRemoteTeam, entries, load, readRunning, readInbox, isUnsettled, isStopped }: TeamStandingOptions) => {
    checkTeam: (owner: string) => void | undefined;
};
export {};
