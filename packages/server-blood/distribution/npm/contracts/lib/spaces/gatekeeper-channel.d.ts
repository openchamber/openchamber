import type { CommandOptions, CommandResult } from './command-contracts.js';
import type { SpaceNetwork } from './space-records.js';
export declare const GATEKEEPER_PROGRAM: string;
export interface GatekeeperGrant {
    id: string;
    upstream: string | null;
    header?: string | null;
    secret?: string | null;
    headers?: {
        [name: string]: string;
    };
}
export interface GatekeeperChannelOptions {
    exec: (spaceId: string, argv: string[], options: CommandOptions & {
        target: string;
    }) => Promise<CommandResult>;
    wait?: (milliseconds: number) => Promise<void>;
    now?: () => number;
}
export declare function createGatekeeperChannel({ exec, wait, now }: GatekeeperChannelOptions): {
    writeProgram: (spaceId: string, { bindAddress }: {
        bindAddress: string;
    }) => Promise<void>;
    waitUntilReady: (spaceId: string) => Promise<void>;
    setNetwork: (spaceId: string, { mode, domains }: Pick<SpaceNetwork, 'mode'> & Partial<Pick<SpaceNetwork, 'domains'>>) => Promise<void>;
    addGrant: (spaceId: string, { id, upstream, header, secret, headers }: GatekeeperGrant) => Promise<void>;
    readPolicy: (spaceId: string) => Promise<{
        mode: string;
        domains: string[];
        grants: string[];
    }>;
    readJournal: (spaceId: string) => Promise<{
        records: {
            at: string;
            listener: string;
            host: string;
            port: number;
            decision: string;
        }[];
        dropped: number;
        since: string;
    }>;
};
