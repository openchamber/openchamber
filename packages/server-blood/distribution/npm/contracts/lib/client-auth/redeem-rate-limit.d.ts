export declare const REDEEM_RATE_LIMIT_MAX_ATTEMPTS = 10;
type RedeemRateLimitResult = {
    remaining: number;
    reset: number;
} & ({
    allowed: true;
} | {
    allowed: false;
    retryAfter: number;
});
export declare const createRedeemRateLimiter: () => {
    check: (key: string) => RedeemRateLimitResult;
    clear: (key: string) => void;
};
export type RedeemRateLimiter = ReturnType<typeof createRedeemRateLimiter>;
export {};
