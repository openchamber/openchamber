import type { Wait } from './wait-file.js';
export interface CheckResultHandlers {
    isCurrent: (wait: Wait) => boolean;
    endUnreadable: (wait: Wait) => void;
    removeCompleted: (wait: Wait) => Promise<void>;
}
export declare const applyCheckResults: (batch: Wait[], results: unknown[], handlers: CheckResultHandlers) => Promise<void>;
