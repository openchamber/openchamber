export type UsageDisplaySettings = {
    usageDisplayMode?: 'usage' | 'remaining';
    usageResetDisplay?: 'absolute' | 'relative';
};
type UsageDisplayCandidate = {
    usageDisplayMode?: unknown;
    usageResetDisplay?: unknown;
};
export declare const sanitizeUsageDisplaySettings: (candidate: UsageDisplayCandidate) => UsageDisplaySettings;
export {};
