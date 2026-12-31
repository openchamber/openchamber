export declare const listCodexLimitResets: () => Promise<{
    limitResets: import("../utils/contracts.js").UsageLimitReset[];
    account: string;
}>;
export declare const claimCodexLimitReset: (account: string) => Promise<void>;
