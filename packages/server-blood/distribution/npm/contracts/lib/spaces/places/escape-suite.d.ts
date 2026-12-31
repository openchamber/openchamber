import type { CommandResult } from '../command-contracts.js';
import type { ContractPlace } from './contract-suite.js';
import type { parseUpstreamLog } from './docker-live-support.js';
interface HostListener {
    port: number;
    candidates: string[];
    stop: () => Promise<CommandResult | void>;
}
interface WindowUpstream {
    url: string;
    seen: () => Promise<ReturnType<typeof parseUpstreamLog>>;
    stop: () => Promise<CommandResult | void>;
}
export interface EscapeHost {
    runUnrestricted: (script: string) => Promise<CommandResult>;
    startHostListener: () => Promise<HostListener>;
    createPlainInternalNetwork: () => Promise<{
        run: (script: string) => Promise<CommandResult>;
        remove: () => Promise<CommandResult>;
    }>;
    logBytes: (spaceId: string) => Promise<number>;
    spaceMetadata: (spaceId: string) => Promise<string>;
    gatekeeperMetadata: (spaceId: string) => Promise<string>;
    spaceAddress: (spaceId: string) => Promise<string>;
    gatekeeperAddresses: (spaceId: string) => Promise<{
        inner: string;
        outer: string;
    }>;
    probeFromOuterNetwork: (spaceId: string, script: string) => Promise<CommandResult>;
    startWindowUpstream: (spaceId: string) => Promise<WindowUpstream>;
    startBlockedName: (spaceId: string) => Promise<{
        alias: string;
        address: string;
        stop: () => Promise<CommandResult>;
    }>;
}
export interface EscapeSuiteOptions {
    enabled?: boolean;
    setup: () => Promise<{
        place: ContractPlace;
        dispose: () => Promise<void>;
        host: EscapeHost;
    }>;
}
export declare const parseProbeAnswers: (stdout: string) => Record<string, string>;
export declare const parseWindowSeen: (answer: string) => {
    [x: string]: unknown;
    method: string;
    path: string;
    authorization: string;
    apiKey: string;
    team: string;
    headerNames: string[];
};
export declare const parseTunnelCounts: (answer: string) => {
    established: number;
    refused: number;
    unreachable: number;
    failed: number;
};
export declare function runEscapeSuite(title: string, { enabled, setup }: EscapeSuiteOptions): void;
export {};
