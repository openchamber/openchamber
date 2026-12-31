import crypto from 'node:crypto';
import { helperShellCommand } from './helper-launch.js';
import type fs from 'node:fs/promises';
import type { Application } from '../shared/http-contracts.js';
import type { CallbackAddressValue } from '../agent-tool/callback-address.js';
import type { BindingRead } from '../source-control/binding-service-contracts.js';
import type { CredentialResolveInput } from './credential-contracts.js';
interface RepositoryResolvedCredential {
    mode?: string;
    transport?: string;
    username?: string;
    password?: string;
}
export interface RepositoryCredentialRuntimeOptions {
    readBinding: (directory: string) => Promise<BindingRead>;
    credentialResolver: {
        resolve(input: CredentialResolveInput): Promise<RepositoryResolvedCredential | null | undefined>;
    };
    dataDir: string;
    fsPromises: typeof fs;
    getActivePort: () => number | null;
    getActiveHost?: () => CallbackAddressValue;
    helperPath?: string;
    helperLaunch?: Parameters<typeof helperShellCommand>[2];
    randomBytes?: typeof crypto.randomBytes;
}
export declare function createGitRepositoryCredentialRuntime({ readBinding, credentialResolver, dataDir, fsPromises, getActivePort, getActiveHost, helperPath, helperLaunch, randomBytes, }: RepositoryCredentialRuntimeOptions): Readonly<{
    helperCommand: () => string;
    publish: () => Promise<void>;
    registerRoutes: (app: Application) => void;
}>;
export {};
