import type { EnvelopeFields } from './zhipuai-windows.js';
export declare const readTeamQuotaAfterFailure: (apiKey: string, payload: EnvelopeFields | null, failure: string) => Promise<{
    ok: boolean;
    usage: {
        windows: Record<string, import("../utils/contracts.js").UsageWindow<number | null, number | null, number | null>>;
    };
    planLabel: string | null;
} | {
    ok: boolean;
    error: string;
}>;
