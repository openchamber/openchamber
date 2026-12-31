import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
interface IntegrateSessionsDependencies {
    client(): SessionClient;
    listProjects(): Promise<readonly string[]>;
}
export interface IntegrateSessionsMove {
    moved: number;
    remaining: number;
    destination: string | null;
}
export declare const onIntegrateSessionsReady: (resume: (directory: string) => void) => void;
export declare const configureIntegrateSessions: (next: IntegrateSessionsDependencies | null) => void;
export declare const listIntegrateProjects: () => Promise<never[] | readonly string[]>;
export declare const moveSessionsOut: (roots: readonly string[], resolveDestination: (relativeDirectory: string) => Promise<string>, assertReachable: () => Promise<void>) => Promise<IntegrateSessionsMove>;
export declare const readProjectPaths: <Settings>(readSettings: () => Promise<Settings>) => () => Promise<string[]>;
export {};
