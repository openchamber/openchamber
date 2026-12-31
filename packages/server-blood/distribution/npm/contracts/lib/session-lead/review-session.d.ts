import { z } from 'zod';
import { dreamRequest } from '../agent-memory/dreaming.js';
import type { reviewContext } from './review.js';
import type { JsonValue } from '../shared/json-values.js';
export declare const reviewCallback: z.ZodObject<{
    sessionID: z.ZodString;
    tool: z.ZodEnum<{
        review_read: "review_read";
        review_submit: "review_submit";
    }>;
    input: z.ZodJSONSchema;
}, z.core.$strict>;
type Target = {
    directory: string;
    model: string;
    variant?: string | undefined;
};
type Options = Parameters<typeof dreamRequest>[0] & {
    hide: (id: string) => void;
};
export declare function createReviewSessions({ hide, ...options }: Options): {
    run: ({ directory, model, variant }: Target, context: ReturnType<typeof reviewContext>, cancel: AbortSignal) => Promise<{
        recommendations: {
            kind: "capacity" | "method" | "waiting";
            action: string;
            reason: string;
            check: string;
            evidenceIds: string[];
            objectiveQuote?: string | undefined;
            taskKey?: string | undefined;
            feasibilityQuote?: string | undefined;
        }[];
    }>;
    observe: (value: JsonValue) => void;
    connect: (signal: AbortSignal) => void;
    handle: (args: z.infer<typeof reviewCallback>) => object | undefined;
};
export {};
