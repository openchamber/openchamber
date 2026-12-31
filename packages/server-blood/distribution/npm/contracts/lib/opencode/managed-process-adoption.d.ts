import type { ManagedProcessRegistry } from './managed-process-registry.js';
import type { ManagedOpenCodeLaunchSpec, OpenCodeLifecycleDependencies } from './lifecycle.js';
import type { ProcessEnvironment } from '../environment/variables.js';
interface AdoptionTarget {
    launch: ManagedOpenCodeLaunchSpec;
    args: string[];
    version: string;
    env: ProcessEnvironment;
    cwd: string;
    instanceDirectory: string;
    previousDirectory: string;
    password: string | null;
}
export declare const managedLaunchFingerprint: (binary: string, args: string[]) => Promise<string>;
export declare const managedUserEnvironmentKeyList = "OPENCHAMBER_MANAGED_USER_ENV_KEYS";
export declare const managedLaunchEnvironmentKeys: (env: ProcessEnvironment, userEnvironment: ProcessEnvironment) => string;
export interface ManagedOpenCodeAdoptionOptions {
    appVersion: string;
    configuredPassword: string | null;
    callbackUrl?: () => string | undefined;
    instanceId: string;
    instanceDirectory: (id: string) => string;
    matchesConfig: (directory: string) => Promise<boolean>;
    restore: (options: {
        directory: string;
        password: string;
        callbackToken: string | undefined;
    }) => void;
}
type RecoveryDependencies = Pick<OpenCodeLifecycleDependencies, 'env' | 'state' | 'setOpenCodePort' | 'syncToHmrState' | 'diagnosticJournal'> & {
    registry: ManagedProcessRegistry;
    adoption: ManagedOpenCodeAdoptionOptions | undefined;
    allowAdoption: boolean;
    signal: AbortSignal;
    prepareTarget: () => Promise<Pick<AdoptionTarget, 'env' | 'version' | 'launch'>>;
    serveArgs: (hostname: string, port: number) => string[];
    publishEnvironment: (env: ProcessEnvironment) => void;
};
export declare const recoverManagedOpenCode: ({ registry, adoption, allowAdoption, env, state, prepareTarget, serveArgs, signal, setOpenCodePort, syncToHmrState, diagnosticJournal, publishEnvironment, }: RecoveryDependencies) => Promise<boolean>;
export {};
