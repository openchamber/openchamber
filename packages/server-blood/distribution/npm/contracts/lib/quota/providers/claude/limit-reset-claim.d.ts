import type { UsageLimitReset } from '../../utils/contracts.js';
export declare const resetClaudeLimitResetClaims: () => void;
export declare const listClaudeLimitResets: () => Promise<{
    limitResets: UsageLimitReset[];
    account: string;
}>;
export declare const claimClaudeLimitReset: (target: {
    kind: UsageLimitReset['kind'];
    model?: string | undefined;
    account: string;
}) => Promise<void>;
