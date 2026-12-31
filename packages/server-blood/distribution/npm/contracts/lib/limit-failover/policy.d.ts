import { z } from 'zod';
export interface LimitFailoverSettings {
    fallbackModel?: string | undefined;
    fallbackVariant?: string | undefined;
    accountSwitchProviders?: string[];
}
export interface LimitFailoverConfigurationInput {
    fallbackModel?: unknown;
    accountSwitchProviders?: unknown;
}
export interface FailoverModel {
    providerID: string;
    id: string;
    variant?: string;
}
export interface LimitFailure {
    resetAt: number;
}
export declare const DEFAULT_EXHAUSTION_MS: number;
export declare const LIMIT_ERROR_TYPES: ReadonlySet<string>;
export declare const parseLimitResetAt: (error: LimitReport['error'] | null | undefined, now: number) => number | null;
export declare const classifyLimitFailure: (report: LimitReport, now: number) => LimitFailure | null;
export declare const isLimitFailoverConfigured: (settings: LimitFailoverConfigurationInput | null | undefined) => boolean;
export declare const parseModelSetting: (value: LimitFailoverConfigurationInput['fallbackModel'], variantValue?: string | null) => FailoverModel | null;
export declare const reportSchema: z.ZodObject<{
    sessionID: z.ZodString;
    providerID: z.ZodString;
    modelID: z.ZodString;
    error: z.ZodObject<{
        type: z.ZodString;
        message: z.ZodCatch<z.ZodString>;
        body: z.ZodDefault<z.ZodCatch<z.ZodNullable<z.ZodString>>>;
        retryAfterMs: z.ZodCatch<z.ZodOptional<z.ZodNumber>>;
    }, z.core.$strip>;
    proposed: z.ZodCatch<z.ZodUnion<readonly [z.ZodObject<{
        retry: z.ZodLiteral<true>;
        delay: z.ZodNumber;
    }, z.core.$strip>, z.ZodObject<{
        retry: z.ZodLiteral<false>;
    }, z.core.$strip>]>>;
    credentials: z.ZodPipe<z.ZodCatch<z.ZodArray<z.ZodUnknown>>, z.ZodTransform<{
        id: string;
        label: string;
    }[], unknown[]>>;
    activeCredentialID: z.ZodCatch<z.ZodOptional<z.ZodString>>;
}, z.core.$strip>;
export type LimitReport = z.output<typeof reportSchema>;
export type LimitReportInput = z.input<typeof reportSchema>;
