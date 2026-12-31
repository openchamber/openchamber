import { z } from 'zod';
import type { ObservedTeam } from '../session-lead/team-status.js';
export declare const ownSessionsSchema: z.ZodObject<{
    sessions: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        directory: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        updated: z.ZodOptional<z.ZodNumber>;
        status: z.ZodOptional<z.ZodObject<{
            type: z.ZodString;
        }, z.core.$strip>>;
        report: z.ZodOptional<z.ZodObject<{
            state: z.ZodEnum<{
                done: "done";
                failed: "failed";
                "needs-decision": "needs-decision";
                waiting: "waiting";
            }>;
            summary: z.ZodString;
            at: z.ZodNumber;
            question: z.ZodOptional<z.ZodString>;
        }, z.core.$strip>>;
    }, z.core.$strip>>;
}, z.core.$strip>;
export declare const observedTeam: ({ sessions }: z.infer<typeof ownSessionsSchema>, now: number) => ObservedTeam;
