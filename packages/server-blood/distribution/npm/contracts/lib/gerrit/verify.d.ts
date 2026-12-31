import type { GerritClientOptions } from './client.js';
export declare function probeGerritVersion({ origin, login, password, fetch, timeoutMs }: GerritClientOptions): Promise<{
    version: null;
    supported: boolean;
} | {
    version: string;
    supported: boolean;
}>;
export declare function verifyGerritCredentials({ origin, login, password, fetch, timeoutMs }: GerritClientOptions): Promise<{
    id: number;
    login?: string;
    username?: string;
    name?: string | null;
    email?: string | null;
    avatarUrl?: string;
} & {
    login: string;
}>;
