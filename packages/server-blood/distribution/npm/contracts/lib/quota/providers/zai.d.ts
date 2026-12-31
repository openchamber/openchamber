import type { LegacyAuthFile } from '../../opencode/auth.js';
import type { UsageWindow } from '../utils/contracts.js';
export declare const providerId = "zai-coding-plan";
export declare const providerName = "z.ai";
export declare const aliases: string[];
interface GiftReset {
    recordId: number;
    expireAt: number;
    grantType?: string;
}
interface GiftResetRequest {
    recordId?: unknown;
    resetType: string;
    grantType?: unknown;
}
type ZaiWindow = UsageWindow & {
    giftReset?: GiftReset;
};
export declare const isConfigured: (auth: LegacyAuthFile) => boolean;
export declare const giftResetTypes: string[];
export declare const useZaiGiftReset: ({ recordId, resetType, grantType }: GiftResetRequest) => Promise<boolean>;
export declare const fetchQuota: () => Promise<import("../utils/contracts.js").QuotaResult<"zai-coding-plan", "z.ai", import("../utils/contracts.js").ProviderUsage> | import("../utils/contracts.js").QuotaResult<"zai-coding-plan", "z.ai", {
    windows: Record<string, ZaiWindow>;
}>>;
export {};
