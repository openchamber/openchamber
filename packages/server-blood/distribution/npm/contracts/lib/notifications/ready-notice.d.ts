import type { NotificationTemplateInfo } from './template-runtime.js';
type ReadyEvent = 'completion' | 'workDone' | 'waitingOnYou';
export declare const readyNoticeDefaults: (locale: string | undefined, event: ReadyEvent, info: NotificationTemplateInfo) => {
    defaults: {
        completion: {
            title: string;
            message: string;
        };
        error: {
            title: string;
            message: string;
        };
        question: {
            title: string;
            message: string;
        };
        subtask: {
            title: string;
            message: string;
        };
        workDone: {
            title: string;
            message: string;
        };
        waitingOnYou: {
            title: string;
            message: string;
        };
    };
    scenarioTitle: string | undefined;
    title: string;
    body: string;
};
export declare const createWorkDoneQueue: () => {
    cancel: (sessionId: string) => void;
    clear(): void;
    schedule(sessionId: string, turnEndedAt: number, send: () => void): void;
};
export {};
