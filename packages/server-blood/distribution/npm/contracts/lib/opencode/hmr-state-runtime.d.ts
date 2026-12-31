import type { ManagedOpenCodeProcess } from './lifecycle.js';
export interface HmrRuntimeState {
    openCodeProcess: ManagedOpenCodeProcess | null;
    openCodePort: number | null;
    openCodeBaseUrl: string | null;
    openCodeWorkingDirectory: string;
    isShuttingDown: boolean;
    signalsAttached: boolean;
    openCodeAuthPassword: string | null;
    openCodeAuthSource: string | null;
}
export interface HmrState extends Omit<HmrRuntimeState, 'openCodeBaseUrl'> {
    openCodeBaseUrl?: string | null;
    userProvidedOpenCodePassword: string | null | undefined;
}
export interface HmrStateDependencies<Key extends string = string> {
    globalThisLike: {
        [K in Key]?: HmrState | undefined;
    };
    os: {
        homedir: () => string;
    };
    processLike: {
        env: NodeJS.ProcessEnv;
    };
    stateKey: Key;
}
export interface HmrAuthState {
    hmrState: HmrState;
    userProvidedOpenCodePassword: string | null;
}
export declare const createHmrStateRuntime: <Key extends string>(dependencies: HmrStateDependencies<Key>) => {
    getOrCreateHmrState: () => HmrState;
    ensureUserProvidedOpenCodePassword: (hmrState: HmrState) => void;
    getUserProvidedOpenCodePassword: (hmrState: HmrState) => string | null;
    resolveOpenCodeAuthFromState: ({ hmrState, userProvidedOpenCodePassword }: HmrAuthState) => {
        openCodeAuthPassword: string | null;
        openCodeAuthSource: string | null;
    };
    syncStateFromRuntime: (hmrState: HmrState, runtime: HmrRuntimeState) => void;
    restoreRuntimeFromState: ({ hmrState, userProvidedOpenCodePassword }: HmrAuthState) => HmrRuntimeState;
};
