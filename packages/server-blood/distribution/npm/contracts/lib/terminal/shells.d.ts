import { statSync } from 'node:fs';
import type * as fsPromises from 'node:fs/promises';
import type * as nodePath from 'node:path';
export type TerminalShellId = 'bash' | 'zsh' | 'sh' | 'fish' | 'pwsh' | 'powershell' | 'cmd' | 'dash' | 'ksh' | 'nu';
export type TerminalShellPreference = 'auto' | TerminalShellId;
export type TerminalLaunchMode = 'interactive' | 'command';
export interface TerminalShellLaunchOptions {
    mode?: TerminalLaunchMode | undefined;
    command?: string | null | undefined;
    loginShell?: boolean;
    platform?: NodeJS.Platform;
}
export interface TerminalShellResolverOptions {
    fs: {
        promises: Pick<typeof fsPromises, 'readFile'>;
        statSync?: typeof statSync;
    };
    path: Pick<typeof nodePath, 'join'>;
    searchPathFor: (name: string, searchPath: string) => string | null;
    isExecutable: (candidate: string) => boolean;
    probePowerShell?: (file: string) => Promise<boolean>;
    buildAugmentedPath?: () => string;
    platform?: NodeJS.Platform;
    env?: NodeJS.ProcessEnv;
}
export type TerminalShellChoice = {
    id: 'auto';
    name: string;
    executable: string | null;
    supportsLogin: boolean;
} | {
    id: TerminalShellId;
    name: string;
    executable: string;
    supportsLogin: boolean;
};
export type TerminalShellResolution = {
    id: 'auto';
    executables: AsyncIterable<string>;
} | {
    id: TerminalShellId;
    executables: string[];
};
export declare const normalizeTerminalShell: (value: string | null | undefined) => "auto" | TerminalShellId | null;
export declare const getTerminalShellLoginArgs: (executable: string, platform?: NodeJS.Platform) => string[] | null;
export declare const buildTerminalShellLaunch: (executable: string, { mode, command, loginShell, platform }?: TerminalShellLaunchOptions) => {
    executable: string;
    args: string[];
};
export declare function terminalShellLaunches(resolution: TerminalShellResolution, loginShell: boolean, platform?: NodeJS.Platform): AsyncGenerator<{
    executable: string;
    loginShell: boolean;
}, void, unknown>;
export declare const createTerminalShellResolver: ({ fs, path, searchPathFor, isExecutable, probePowerShell, buildAugmentedPath, platform, env }: TerminalShellResolverOptions) => {
    list: () => Promise<TerminalShellChoice[]>;
    resolve: (preference: string | null | undefined, { loginShell }?: {
        loginShell?: boolean;
    }) => Promise<TerminalShellResolution>;
};
