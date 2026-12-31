import type { WaitingPageChange } from './session-runtime.js';
export interface WaitingPageAnnouncement extends WaitingPageChange {
    sessionId: string;
    callId: string;
    title?: string;
    directory?: string | null;
    restored?: boolean;
}
type PageEvent = {
    type: 'openchamber:page-waiting';
    properties: {
        sessionID: string;
        directory: string | null | undefined;
        page: {
            id: string;
            title: string | undefined;
        };
    };
} | {
    type: 'openchamber:page-settled';
    properties: {
        sessionID: string;
        pageID: string;
    };
};
export declare const createWaitingPageAnnouncer: ({ trackWaitingPage, broadcast, push, toExtensions }: {
    trackWaitingPage: (change: WaitingPageChange) => void;
    broadcast: (event: PageEvent) => void;
    push: (event: PageEvent) => Promise<void>;
    toExtensions: (event: PageEvent, directory?: string) => void;
}) => (change: WaitingPageAnnouncement) => void;
export {};
