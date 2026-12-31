import type { OpenCodeEnvState, createOpenCodeEnvRuntime } from './env-runtime.js';
import type path from 'node:path';
export type OpenCodeResolutionDependencies = Pick<ReturnType<typeof createOpenCodeEnvRuntime>, 'resolveOpencodeCliPath' | 'applyOpencodeBinaryFromSettings' | 'ensureOpencodeCliEnv' | 'resolveManagedOpenCodeLaunchSpec'> & {
    path: Pick<typeof path, 'dirname'>;
    getResolvedState: () => OpenCodeEnvState;
    setResolvedOpencodeBinarySource: (source: OpenCodeEnvState['resolvedOpencodeBinarySource']) => void;
};
export declare const createOpenCodeResolutionRuntime: (dependencies: OpenCodeResolutionDependencies) => {
    getOpenCodeResolutionSnapshot: (settings: {
        opencodeBinary?: unknown;
    } | null) => Promise<{
        configured: string | null;
        resolved: string | null;
        resolvedDir: string | null;
        source: "bundled" | "env" | "fallback" | "path" | "policy" | "settings" | "shell" | "unknown" | "where" | null;
        detectedNow: string | null;
        detectedSourceNow: "bundled" | "env" | "fallback" | "path" | "policy" | "settings" | "shell" | "unknown" | "where" | null | undefined;
        launchBinary: string | null;
        launchArgs: string[];
        launchWrapperType: string | null;
        viaWsl: boolean;
        wslBinary: null;
        wslPath: null;
        wslDistro: null;
        node: string | null;
        bun: string | null;
    }>;
};
