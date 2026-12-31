import type { MessageSearchStore } from './store.js';
export type WorkerCall = {
    [M in keyof MessageSearchStore]: {
        id: number;
        method: M;
        args: Parameters<MessageSearchStore[M]>;
    };
}[keyof MessageSearchStore];
export type WorkerValueReply = {
    [M in keyof MessageSearchStore]: {
        id: number;
        ok: true;
        method: M;
        value: ReturnType<MessageSearchStore[M]>;
    };
}[keyof MessageSearchStore];
