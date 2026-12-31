import { z } from 'zod';
import type { ScheduledTaskProvenance } from '../scheduled-tasks/existing-session.js';
import type { QueueSendConfig } from './send-config.js';
type BeforeSend = (sessionId: string, directory: string, item: {
    scheduledTask: ScheduledTaskProvenance;
    sendConfig: {
        agent?: string | undefined;
    };
}) => Promise<void>;
type SendingItem = {
    id: string;
};
type ScheduledItem = SendingItem & {
    scheduledTask: ScheduledTaskProvenance;
    sendConfig: QueueSendConfig;
};
declare const isRefusal: (data: unknown, params?: z.core.ParseContext<z.core.$ZodIssue>) => boolean;
export declare const createScheduledSends: (beforeSend: BeforeSend | undefined, routesAuto: boolean) => {
    assertNotCancelled: (item: SendingItem) => void;
    check: (sessionId: string, directory: string, item: ScheduledItem, agent: string | null | undefined) => Promise<void>;
    checkBeforeRouting: (sessionId: string, directory: string, item: ScheduledItem) => Promise<void>;
    cancelIfSending: (item: SendingItem, sendingId: string | undefined) => boolean;
    isFinal: (item: SendingItem, error: Parameters<typeof isRefusal>[0]) => boolean;
    finish: (item: SendingItem) => void;
};
export {};
