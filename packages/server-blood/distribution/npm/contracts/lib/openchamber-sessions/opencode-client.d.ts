import { OpenCode, type OpenCodeClient } from '@opencode/client';
import type { SessionClient } from './opencode-client-contract.js';
export type DirectoryTrustCheck = (directory: string) => boolean | Promise<boolean>;
export declare const assertOpenCodeDirectoryTrusted: (directory: string | null | undefined, isOpenCodeDirectoryTrusted: DirectoryTrustCheck | null | undefined) => Promise<void>;
export interface OpenCodeClientOptions {
    baseUrl: string;
    headers?: Parameters<typeof OpenCode.make>[0]['headers'];
    directory?: string | undefined;
    beforeRequest?: (pathname: string, method: string) => void;
}
export declare function createOpenCodeClient(options: OpenCodeClientOptions): SessionClient & Pick<OpenCodeClient, 'rpc'> & {
    experimental: {
        session: Pick<OpenCodeClient['experimental']['session'], 'side'>;
    };
};
