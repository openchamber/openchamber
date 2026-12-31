import type { createSessionAssistRuntime } from '../session-assist/runtime.js';
import type { TurnNotificationVerdict } from '../session-work/runtime.js';
import type { NotificationTriggerEvent, TriggerInfo } from './runtime.js';
type Send = (event: NotificationTriggerEvent, options: {
    verdict: Promise<TurnNotificationVerdict | null> | undefined;
}) => Promise<void>;
export declare function createAssistantReplies(send: Send): {
    rememberAssistantStep: (info: TriggerInfo | undefined) => void;
    withRememberedStep: (info: TriggerInfo | undefined) => TriggerInfo | undefined;
    peek: (sessionId: string) => string | undefined;
    recoveredPublication: (sessionID: string, directory: string, assist: ReturnType<typeof createSessionAssistRuntime>['processPayload'], idle?: NotificationTriggerEvent) => Promise<void> | undefined;
    rememberPublication(sessionId: string, id: string, text: string): void;
    forgetPublication(sessionId: string): void;
    take(sessionId: string): {
        id: string | undefined;
        text: string | undefined;
    };
    forget(sessionId: string): void;
    forgetAll(): void;
};
export {};
