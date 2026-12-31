import type { SshKeySnapshot } from './credential-resolver.js';
export declare const managedSshCommand: (privateKeyPath: string) => string;
export declare const managedEnvironment: (source: NodeJS.ProcessEnv, platform: NodeJS.Platform) => {
    [key: string]: string | undefined;
};
export declare const managedConfigKeysArgs: () => string[];
export declare const isUrlRewriteKey: (key: string) => boolean;
export declare const isolateManagedHome: (env: NodeJS.ProcessEnv, platform: NodeJS.Platform) => void;
export declare const managedTransferConfig: (env: NodeJS.ProcessEnv, protocol: string, platform: NodeJS.Platform, readConfigKeys: (env: NodeJS.ProcessEnv) => Promise<string[]>) => Promise<{
    env: NodeJS.ProcessEnv;
    configuredKeys: string[];
}>;
export declare const managedBaseConfigArgs: (platform: NodeJS.Platform) => string[];
export declare const managedHttpsConfigArgs: (rawEndpoint: string, configuredKeys: readonly string[]) => string[];
export declare const managedHttpsConfigEnv: (rawEndpoint: string, configuredKeys: readonly string[]) => NodeJS.ProcessEnv;
export declare const applyManagedSshKey: (env: NodeJS.ProcessEnv, key: SshKeySnapshot) => (string | undefined)[];
