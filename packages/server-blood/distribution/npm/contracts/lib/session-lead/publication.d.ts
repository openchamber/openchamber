import { z } from 'zod';
import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import type { LeadActionDependencies } from './actions.js';
import type { LeadJournal } from './journal.js';
import { type createChatReplies } from './chat-replies.js';
import { type createPublishReminder } from './publish-reminder.js';
declare const record: z.ZodObject<{
    id: z.ZodString;
    type: z.ZodString;
    outcome: z.ZodOptional<z.ZodString>;
    finish: z.ZodOptional<z.ZodString>;
    error: z.ZodUnknown;
    time: z.ZodOptional<z.ZodObject<{
        created: z.ZodOptional<z.ZodNumber>;
        completed: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    content: z.ZodUnknown;
    metadata: z.ZodOptional<z.ZodUnknown>;
}, z.core.$strip>;
type Message = z.infer<typeof record>;
export declare const cardAnchor: (messageId: string, key: string) => string;
export declare function publicationTarget(messages: Message[], anchor: string): string | null | undefined;
export declare function createPublications(journal: LeadJournal, client: (directory: string) => SessionClient, directoryOf: (id: string) => Promise<string | null>, update: LeadActionDependencies['updateMetadata'], remind: ReturnType<typeof createPublishReminder>, changedOverview?: (owner: string) => void, replay?: ReturnType<typeof createChatReplies>['replay']): {
    idle: (owner: string) => void;
    recover: () => void;
    stop: () => void;
};
export {};
