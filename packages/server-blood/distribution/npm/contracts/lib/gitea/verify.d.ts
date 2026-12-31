import type { GiteaClientOptions } from './client.js';
export type GiteaVerificationOptions = Pick<GiteaClientOptions, 'origin' | 'token' | 'fetch' | 'timeoutMs' | 'label'>;
export interface GiteaUser {
    id: number;
    login: string;
    avatarUrl?: string;
    name?: string;
    email?: string;
}
export declare const isForgejoVersion: (value: string | null | undefined) => boolean;
export declare function probeGiteaVersion({ origin, token, fetch, timeoutMs, label }: GiteaVerificationOptions): Promise<{
    version: null;
    supported: boolean;
    edition: null;
} | {
    version: string;
    supported: boolean;
    edition: string;
}>;
export declare function verifyGiteaToken({ origin, token, fetch, timeoutMs, label }: GiteaVerificationOptions): Promise<GiteaUser>;
