import type { createTerminalRuntime } from '../terminal/runtime.js';
import type { ControlInput } from './contracts.js';
export interface TerminalReadDependencies {
    readSettings: () => Promise<{
        agentTerminalToolEnabled?: unknown;
    } | null>;
    getTerminalRuntime?: (() => Pick<ReturnType<typeof createTerminalRuntime>, 'listTerminals' | 'readTerminal'> | null) | null;
}
export declare const createTerminalReadAction: ({ readSettings, getTerminalRuntime }: TerminalReadDependencies) => (action: string, input?: ControlInput, contextDirectory?: ControlInput['directory']) => Promise<import("../terminal/runtime.js").TerminalRead | {
    terminals: (import("../terminal/runtime.js").TerminalListing & { terminalId: string })[];
}>;
