import type { TokenWindowLimit, UsageWindow } from '../utils/contracts.js';
export interface EnvelopeFields {
    code?: unknown;
    success?: unknown;
    msg?: unknown;
}
export type QuotaEnvelope = EnvelopeFields & {
    data?: unknown;
};
interface CodingPlanLimitFields extends TokenWindowLimit {
    type?: unknown;
    currentValue?: unknown;
    remaining?: unknown;
    usage?: unknown;
    percentage?: unknown;
    nextResetTime?: unknown;
}
export declare const hasPayloadFields: (value: unknown) => value is QuotaEnvelope;
export declare const hasDataFields: (value: unknown) => value is {
    limits?: unknown;
    level?: unknown;
};
export declare const isLimitArray: (value: unknown) => value is unknown[];
export declare const isNumber: (value: unknown) => value is number;
export declare const isCreditLimit: (value: unknown) => value is CodingPlanLimitFields;
export declare const isTimeLimit: (value: unknown) => value is CodingPlanLimitFields;
export declare const formatCreditValueLabel: (limit: CodingPlanLimitFields) => string | null;
export declare const creditAmounts: (limit: CodingPlanLimitFields) => {
    used: number;
    limit: number;
    remaining?: undefined;
} | {
    used: number;
    limit: number;
    remaining: number;
} | undefined;
export declare const envelopeError: (payload: EnvelopeFields | null | undefined) => string | null;
export declare const usageWindowsFrom: (payload: QuotaEnvelope | null) => Record<string, UsageWindow<number | null, number | null, number | null>>;
export declare const planLabelFrom: (payload: QuotaEnvelope | null) => string | null;
export {};
