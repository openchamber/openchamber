import type { SessionActivityProbe, SessionJob } from '../opencode/session-activity.js';
import type { ShellState, WorkItem } from './bound-wait.js';
export interface OwnWorkSources {
    extensionWaits: {
        load: () => Promise<void>;
        snapshot: () => {
            waits: {
                waitId: string;
                sessionID: string;
                source: string;
                title?: string | undefined;
            }[];
        };
    };
    prWatch: {
        listWaits: (sessionID: string) => Promise<{
            waitId: string;
            title: string;
        }[]>;
    };
    workflows: {
        list: (scope: {
            sessionId: string;
        }) => Promise<{
            id: string;
            name: string;
            state: string;
        }[]>;
    };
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
    dispatched: (sessionId: string, active: ReadonlySet<string>) => string[];
    readShell: (shellId: string, directory: string) => Promise<ShellState | null>;
}
export declare const createOwnWork: ({ jobs, sources, dispatched, readShell }: OwnWorkOptions) => {
    read: (sessionId: string, active: ReadonlySet<string>) => Promise<OwnWork | null>;
};
export {};
