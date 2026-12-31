import { z } from 'zod';
import type { JsonValue } from '@openchamber/sdk';
import type { WaitArgs } from './wake-message.js';
export declare const sessionIdSchema: z.ZodString;
declare const waitSchema: z.ZodObject<{
    id: z.ZodString;
    sessionID: z.ZodString;
    directory: z.ZodNullable<z.ZodString>;
    guestId: z.ZodNullable<z.ZodString>;
    extensionName: z.ZodCatch<z.ZodNullable<z.ZodString>>;
    type: z.ZodString;
    title: z.ZodString;
    label: z.ZodNullable<z.ZodString>;
    args: z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean]>>;
    state: z.ZodUnknown;
    startedAt: z.ZodNumber;
    nextCheckAt: z.ZodNumber;
    failingSince: z.ZodCatch<z.ZodNullable<z.ZodNumber>>;
    wake: z.ZodNullable<z.ZodObject<{
        outcome: z.ZodEnum<{
            ended: "ended";
            fired: "fired";
        }>;
        summary: z.ZodString;
        messageID: z.ZodNullable<z.ZodString>;
    }, z.core.$strip>>;
}, z.core.$strip>;
export type Wait = Omit<z.output<typeof waitSchema>, 'args'> & {
    args: WaitArgs;
};
export declare const parse: <S extends z.ZodType>(schema: S, value: Parameters<S['safeParse']>[0]) => z.output<S> | null;
export declare const parseJson: (text: string) => JsonValue | undefined;
export declare function createWaitFile({ dataDir, now, warn }: {
    dataDir: string;
    now: () => number;
    warn: (message: string) => void;
}): {
    read: () => Promise<{
        waits: Wait[];
        revision: number;
    }>;
    write: (waits: Wait[], revision: number) => Promise<void>;
};
export {};
