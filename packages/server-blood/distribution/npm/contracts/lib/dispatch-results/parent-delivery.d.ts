import type { WatchReports } from '../watch/contracts.js';
import { type DispatchResultMessage } from './message.js';
import { type DispatchOutbox } from './remote-owner.js';
import type { DispatchEntry } from './runtime.js';
interface ParentDeliveryOptions {
    watchReports?: WatchReports | undefined;
    outbox: () => DispatchOutbox | null;
    now: () => number;
    isSessionArchived: (sessionId: string) => boolean | Promise<boolean>;
    isCurrent: (entry: DispatchEntry) => boolean;
    persist: (ids: string[]) => Promise<void>;
    postToParent: (sessionId: string, message: DispatchResultMessage & {
        id: string;
        delivery: 'steer';
        resume: boolean;
    }) => Promise<void>;
}
export declare const createParentDelivery: ({ watchReports, outbox, now, isSessionArchived, isCurrent, persist, postToParent }: ParentDeliveryOptions) => {
    deliver: (entry: DispatchEntry, message: DispatchResultMessage, group?: DispatchEntry[]) => Promise<'delivered' | 'parent-gone' | 'aborted'>;
    isRefused: (entry: DispatchEntry) => boolean;
    hasRefused: (sessionId: string) => boolean;
    forgetRefused: (sessionId: string) => boolean;
};
export {};
