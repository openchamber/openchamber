import { z } from 'zod';
export interface QueueSendConfig {
    providerID?: string;
    modelID?: string;
    agent?: string;
    variant?: string;
    keepSessionModel?: boolean;
    keepSessionAgent?: boolean;
}
export declare const parseSendConfig: (data: unknown, params?: z.core.ParseContext<z.core.$ZodIssue>) => QueueSendConfig | null;
export declare const switchesQueuedModel: (sendConfig: QueueSendConfig, routed: boolean, scheduled: boolean) => boolean;
