import { z } from 'zod';
import type { ScheduledTaskProvenance } from '../scheduled-tasks/existing-session.js';
export interface ScheduledPromptMetadata {
    source: 'openchamber-schedule';
    schedule: {
        id: string;
        name?: string;
    };
}
export declare const parseScheduledProvenance: (data: unknown, params?: z.core.ParseContext<z.core.$ZodIssue>) => ScheduledTaskProvenance | null;
export declare const scheduledPromptMetadata: ({ taskId, taskName }: ScheduledTaskProvenance) => ScheduledPromptMetadata;
