import type { RunResult, TransportContext } from './network-execution-contracts.js';
interface SshLfsLogin {
    endpoint: string;
    headers: [string, string][];
}
export declare function requestSshLfsLogin(context: TransportContext, sshRemote: string, derivedEndpoint: string, runGit: (args: string[], env: NodeJS.ProcessEnv) => Promise<RunResult>): Promise<SshLfsLogin | null>;
export declare function withLfsLogin(context: TransportContext, { endpoint, headers }: SshLfsLogin): TransportContext;
export {};
