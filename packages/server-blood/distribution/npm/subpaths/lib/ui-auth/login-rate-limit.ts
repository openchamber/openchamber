import { binding } from '../../native.js';
import { rateLimitKey } from '../security/client-address.js';
import type * as API from '../../../contracts/lib/ui-auth/login-rate-limit.js';

interface Attempts { count: number; lastAttempt: number; lockedUntil?: number }
interface Verdict { allowed: boolean; expired: boolean; lockUntil?: number; remaining: number; reset: number; retryAfter: number }
const judge = binding<(record: Attempts | undefined, now: number, limit: number) => Verdict>('uiAuth.rate');
const unaddressed = 'rate-limit:no-ip';
const limit = Number(process.env.OPENCHAMBER_RATE_LIMIT_MAX_ATTEMPTS) || 10;
const sharedLimit = Number(process.env.OPENCHAMBER_RATE_LIMIT_NO_IP_MAX_ATTEMPTS) || 3;
const attempts = new Map<string, Attempts>();
let timer: NodeJS.Timeout | undefined;
const keyOf = (req: Parameters<typeof API.clearRateLimit>[0]) => rateLimitKey(req, unaddressed);
export const recordFailedAttempt: typeof API.recordFailedAttempt = async req => {
  const key = keyOf(req);
  const lastAttempt = Date.now();
  const previous = attempts.get(key);
  const recent = previous && lastAttempt - previous.lastAttempt <= 300000;
  attempts.set(key, { count: recent ? previous.count + 1 : 1, lastAttempt });
};
export const clearRateLimit: typeof API.clearRateLimit = async req => { attempts.delete(keyOf(req)); };
export const startRateLimitCleanup: typeof API.startRateLimitCleanup = () => {
  timer ??= setInterval(() => {
    const now = Date.now();
    for (const [key, { lockedUntil, lastAttempt }] of attempts) {
      if ((lockedUntil && now >= lockedUntil) || now - lastAttempt > 3600000) attempts.delete(key);
    }
  }, 3600000).unref();
};
export const admitLoginAttempt: typeof API.admitLoginAttempt = async (req, res) => {
  const key = keyOf(req);
  const now = Date.now();
  const most = key === unaddressed ? sharedLimit : limit;
  const record = attempts.get(key);
  const { allowed, expired, lockUntil, remaining, reset, retryAfter } = judge(record, now, most);
  if (expired) attempts.delete(key);
  if (lockUntil) attempts.set(key, { count: (record?.count ?? 0) + 1, lastAttempt: now, lockedUntil: lockUntil });
  res.setHeader('X-RateLimit-Limit', most);
  res.setHeader('X-RateLimit-Remaining', remaining);
  res.setHeader('X-RateLimit-Reset', reset);
  if (allowed) return true;
  res.setHeader('Retry-After', retryAfter);
  res.status(429).json({ error: 'Too many login attempts, please try again later', retryAfter });
  return false;
};
export const disposeLoginRateLimit: typeof API.disposeLoginRateLimit = () => {
  attempts.clear();
  clearInterval(timer);
  timer = undefined;
};
