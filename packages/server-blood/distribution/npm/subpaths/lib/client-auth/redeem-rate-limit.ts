import { binding } from '../../native.js';
import type { RedeemRateLimiter } from '../../../contracts/lib/client-auth/redeem-rate-limit.js';

export const REDEEM_RATE_LIMIT_MAX_ATTEMPTS = 10;
export const createRedeemRateLimiter = binding<() => RedeemRateLimiter>('account.limiter');
