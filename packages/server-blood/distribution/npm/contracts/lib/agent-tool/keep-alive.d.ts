import type { ResultFields } from './runtime.js';
import type { Response } from '../shared/http-contracts.js';
export declare const keepResponseAlive: (res: Response, intervalMs?: number) => {
    accept: () => void;
    send: (result: ResultFields) => Response<unknown>;
    stop: () => void;
};
