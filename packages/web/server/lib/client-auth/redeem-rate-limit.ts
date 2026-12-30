const REDEEM_RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
export const REDEEM_RATE_LIMIT_MAX_ATTEMPTS = 10;
const MAX_TRACKED_REDEEM_KEYS = 4096;

type RedeemRateLimitResult = {
  remaining: number;
  reset: number;
} & ({ allowed: true } | { allowed: false; retryAfter: number });

export const createRedeemRateLimiter = () => {
  const attempts = new Map<string, { count: number; firstAttemptAt: number }>();

  const check = (key: string): RedeemRateLimitResult => {
    const now = Date.now();
    for (const [entryKey, entry] of attempts.entries()) {
      if (!entry || now - entry.firstAttemptAt >= REDEEM_RATE_LIMIT_WINDOW_MS) {
        attempts.delete(entryKey);
      }
    }
    const entry = attempts.get(key);
    if (!entry) {
      if (attempts.size >= MAX_TRACKED_REDEEM_KEYS) {
        const oldestKey = attempts.keys().next().value;
        if (oldestKey !== undefined) {
          attempts.delete(oldestKey);
        }
      }
      attempts.set(key, { count: 1, firstAttemptAt: now });
      return { allowed: true, remaining: REDEEM_RATE_LIMIT_MAX_ATTEMPTS - 1, reset: Math.ceil((now + REDEEM_RATE_LIMIT_WINDOW_MS) / 1000) };
    }
    const reset = Math.ceil((entry.firstAttemptAt + REDEEM_RATE_LIMIT_WINDOW_MS) / 1000);
    if (entry.count >= REDEEM_RATE_LIMIT_MAX_ATTEMPTS) {
      return {
        allowed: false,
        remaining: 0,
        reset,
        retryAfter: Math.max(1, Math.ceil((entry.firstAttemptAt + REDEEM_RATE_LIMIT_WINDOW_MS - now) / 1000)),
      };
    }
    entry.count += 1;
    return { allowed: true, remaining: REDEEM_RATE_LIMIT_MAX_ATTEMPTS - entry.count, reset };
  };

  const clear = (key: string) => {
    attempts.delete(key);
  };

  return { check, clear };
};

export type RedeemRateLimiter = ReturnType<typeof createRedeemRateLimiter>;
