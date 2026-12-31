import { z } from 'zod';
declare const turnSchema: z.ZodObject<{
    sessionId: z.ZodOptional<z.ZodString>;
    afterIdleId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    admitted: z.ZodOptional<z.ZodBoolean>;
    delivered: z.ZodOptional<z.ZodBoolean>;
    answer: z.ZodOptional<z.ZodObject<{
        value: z.ZodUnknown;
    }, z.core.$strip>>;
}, z.core.$strip>;
type SavedTurn = z.infer<typeof turnSchema>;
export declare const openMachineWorkflowTurn: (dataDir: string, key: string) => Promise<{
    readonly saved: {
        sessionId?: string | undefined;
        afterIdleId?: string | null | undefined;
        admitted?: boolean | undefined;
        delivered?: boolean | undefined;
        answer?: {
            value: unknown;
        } | undefined;
    } | null;
    update: (patch: Partial<SavedTurn>) => Promise<void>;
    flush: () => Promise<void>;
}>;
export {};
