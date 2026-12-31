import type { Wait } from './wait-file.js';
import type { ScriptHistory } from './script-history.js';
import type { WaitArgs } from './wake-message.js';
export interface PublicWait extends ScriptHistory {
    waitId: string;
    sessionID: string;
    directory: string | null;
    source: string;
    extension: string;
    title: string;
    label: string | null;
    args: WaitArgs;
    startedAt: number;
    status: 'waking' | 'waiting';
}
export declare const sourceOf: (wait: Wait) => string;
export declare const toPublicWait: (wait: Wait) => PublicWait;
