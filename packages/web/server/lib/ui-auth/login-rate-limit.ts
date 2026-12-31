import type { Request, Response } from '../shared/http-contracts.js';
import { rateLimitKey } from '../security/client-address.js';

interface RateLimitRecord {
  count: number;
  lastAttempt: number;
  lockedUntil?: number;
}

interface RateLimitHeaders {
  limit: number;
  remaining: number;
  reset: number;
}

type RateLimitResult = RateLimitHeaders & (
  { allowed: true } | { allowed: false; retryAfter: number; locked: true }
);

const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const RATE_LIMIT_MAX_ATTEMPTS = Number(process.env.OPENCHAMBER_RATE_LIMIT_MAX_ATTEMPTS) || 10;
const RATE_LIMIT_LOCKOUT_MS = 15 * 60 * 1000;
const RATE_LIMIT_CLEANUP_MS = 60 * 60 * 1000;
const RATE_LIMIT_NO_IP_MAX_ATTEMPTS = Number(process.env.OPENCHAMBER_RATE_LIMIT_NO_IP_MAX_ATTEMPTS) || 3;

const loginRateLimiter = new Map<string, RateLimitRecord>();
let rateLimitCleanupTimer: ReturnType<typeof setInterval> | null = null;

const getRateLimitKey = (req: Request) => rateLimitKey(req, 'rate-limit:no-ip');

const maxAttemptsFor = (key: string) => (key === 'rate-limit:no-ip' ? RATE_LIMIT_NO_IP_MAX_ATTEMPTS : RATE_LIMIT_MAX_ATTEMPTS);

const checkRateLimit = async (req: Request): Promise<RateLimitResult> => {
  const key = getRateLimitKey(req);

  const now = Date.now();
  const maxAttempts = maxAttemptsFor(key);

  const record = loginRateLimiter.get(key);

  if (record?.lockedUntil && now < record.lockedUntil) {
    return {
      allowed: false,
      retryAfter: Math.ceil((record.lockedUntil - now) / 1000),
      locked: true,
      limit: maxAttempts,
      remaining: 0,
      reset: Math.ceil(record.lockedUntil / 1000)
    };
  }

  if (record?.lockedUntil && now >= record.lockedUntil) {
    loginRateLimiter.delete(key);
  }

  if (!record || now - record.lastAttempt > RATE_LIMIT_WINDOW_MS) {
    return {
      allowed: true,
      limit: maxAttempts,
      remaining: maxAttempts,
      reset: Math.ceil((now + RATE_LIMIT_WINDOW_MS) / 1000)
    };
  }

  if (record.count >= maxAttempts) {
    const lockedUntil = now + RATE_LIMIT_LOCKOUT_MS;
    loginRateLimiter.set(key, { count: record.count + 1, lastAttempt: now, lockedUntil });
    return {
      allowed: false,
      retryAfter: Math.ceil(RATE_LIMIT_LOCKOUT_MS / 1000),
      locked: true,
      limit: maxAttempts,
      remaining: 0,
      reset: Math.ceil(lockedUntil / 1000)
    };
  }

  const remaining = maxAttempts - record.count;
  const reset = Math.ceil((record.lastAttempt + RATE_LIMIT_WINDOW_MS) / 1000);
  return {
    allowed: true,
    limit: maxAttempts,
    remaining,
    reset
  };
};

export const recordFailedAttempt = async (req: Request) => {
  const key = getRateLimitKey(req);

  const now = Date.now();
  const record = loginRateLimiter.get(key);

  const expired = !record || now - record.lastAttempt > RATE_LIMIT_WINDOW_MS;
  loginRateLimiter.set(key, { count: expired ? 1 : record.count + 1, lastAttempt: now });
};

export const clearRateLimit = async (req: Request) => {
  const key = getRateLimitKey(req);

  loginRateLimiter.delete(key);
};

const cleanupRateLimitRecords = () => {
  const now = Date.now();
  for (const [key, record] of loginRateLimiter.entries()) {
    const isExpired = record.lockedUntil && now >= record.lockedUntil;
    const isStale = now - record.lastAttempt > RATE_LIMIT_CLEANUP_MS;
    if (isExpired || isStale) {
      loginRateLimiter.delete(key);
    }
  }
};

export const startRateLimitCleanup = () => {
  if (!rateLimitCleanupTimer) {
    rateLimitCleanupTimer = setInterval(cleanupRateLimitRecords, RATE_LIMIT_CLEANUP_MS);
    rateLimitCleanupTimer.unref();
  }
};

export const admitLoginAttempt = async (req: Request, res: Response) => {
  const rateLimitResult = await checkRateLimit(req);

  res.setHeader('X-RateLimit-Limit', rateLimitResult.limit);
  res.setHeader('X-RateLimit-Remaining', rateLimitResult.remaining);
  res.setHeader('X-RateLimit-Reset', rateLimitResult.reset);

  if (!rateLimitResult.allowed) {
    res.setHeader('Retry-After', rateLimitResult.retryAfter);
    res.status(429).json({
      error: 'Too many login attempts, please try again later',
      retryAfter: rateLimitResult.retryAfter,
    });
    return false;
  }
  return true;
};

export const disposeLoginRateLimit = () => {
  loginRateLimiter.clear();
  if (rateLimitCleanupTimer) {
    clearInterval(rateLimitCleanupTimer);
    rateLimitCleanupTimer = null;
  }
};
