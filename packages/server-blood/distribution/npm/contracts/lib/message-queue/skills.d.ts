import { z } from 'zod';
import type { ScheduledPromptMetadata } from './scheduled-provenance.js';
interface FetchOptions {
    directory?: string | undefined;
    method?: string;
    body?: object;
    query?: Record<string, string>;
}
export interface SkillInstruction {
    id: string;
    names: string[];
}
interface SkillCarrier {
    skills?: string[];
    skillInstructions?: SkillInstruction[];
}
interface PromptBody {
    text: string;
    files?: {
        uri: string;
        name?: string;
    }[];
    agents?: {
        name: string;
    }[];
    skills?: {
        id: string;
    }[];
    metadata?: ScheduledPromptMetadata;
}
export declare const catalogScope: (directory: string | undefined) => {
    directory: string | undefined;
    query: {
        'location[directory]': string;
    } | {
        'location[directory]'?: undefined;
    };
};
export declare const awaitCatalog: <Result>(openCodeFetch: (fetchPath: string, options?: FetchOptions) => Promise<Result>, directory: string | undefined) => Promise<void>;
export declare const parseQueuedSkills: (data: unknown, params?: z.core.ParseContext<z.core.$ZodIssue>) => string[];
export declare const parseSkillInstructions: (data: unknown, params?: z.core.ParseContext<z.core.$ZodIssue>) => SkillInstruction[];
export declare function createQueuedSkills<Result>({ openCodeFetch, persist, now }: {
    openCodeFetch: (fetchPath: string, options?: FetchOptions) => Promise<Result>;
    persist: () => Promise<void>;
    now: () => number;
}): {
    prepare: (sessionId: string, directory: string, item: SkillCarrier, isCommand: boolean, commitRevert: () => Promise<void>) => Promise<{
        commitStagedRevert: () => Promise<void>;
        admitUnresolved: () => Promise<void>;
        sendPrompt: (text: string, files: NonNullable<PromptBody['files']>, agentMention: string | undefined, metadata?: ScheduledPromptMetadata) => Promise<void>;
    }>;
};
export {};
