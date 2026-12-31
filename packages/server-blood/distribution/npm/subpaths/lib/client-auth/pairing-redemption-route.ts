import { binding } from '../../native.js';
import { readServerIdentity } from '../server-frame/server-identity.js';
import { isNumber } from '../shared/object-guards.js';
import { hasErrorMessage } from '../notifications/inputs.js';
import { REDEEM_RATE_LIMIT_MAX_ATTEMPTS } from './redeem-rate-limit.js';
import type { registerPairingRedemptionRoute as Register } from '../../../contracts/lib/client-auth/pairing-redemption-route.js';
import type { RedemptionInput } from './contracts.js';

const subject = binding<(id: RedemptionInput['pairingId']) => string>('account.pairSubject');
const invalid = 'Invalid or expired pairing session';
export const registerPairingRedemptionRoute: typeof Register = (app, {
  express, clientPairingRuntime, rateLimiter, requestIp, readBody, requestOrigin, removeClientPushDevices, reconcileRelay,
  getServerLabel, getServerId,
}) => {
  app.post('/api/client-auth/pairing/redeem', express.json({ limit: '64kb' }), async (req, res, next) => {
    const key = () => {
      const id = subject(readBody(req)?.pairingId);
      return `${requestIp(req)}:${id}`;
    };
    try {
      const limit = rateLimiter.check(key());
      res.setHeader('X-RateLimit-Limit', REDEEM_RATE_LIMIT_MAX_ATTEMPTS);
      res.setHeader('X-RateLimit-Remaining', limit.remaining);
      res.setHeader('X-RateLimit-Reset', limit.reset);
      if (!limit.allowed) {
        res.setHeader('Retry-After', limit.retryAfter);
        return res.status(429).json({ error: invalid });
      }
      const { pairingId, secret, clientLabel, clientKind, deviceName, devicePlatform, deviceModel, appVersion, dedupeKey, hubServerId } = readBody(req) ?? {};
      const result = await clientPairingRuntime.redeemPairingSession({
        pairingId, secret, clientLabel, clientKind, deviceName, devicePlatform, deviceModel, appVersion, dedupeKey, hubServerId,
      });
      rateLimiter.clear(key());
      if (result.replacedClientIds?.length) {
        await removeClientPushDevices(result.replacedClientIds).catch(error => {
          console.warn('Failed to remove push registrations of a replaced client:', error?.message ?? error);
        });
      }
      void reconcileRelay();
      const identity = await readServerIdentity(getServerId);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true, server: { label: getServerLabel(), url: requestOrigin(req), fingerprint: result.pairing?.fingerprint || null },
        client: result.client, clientToken: result.token, ...identity,
      });
    } catch (error) {
      if (hasErrorMessage(error) && error.message === invalid) {
        res.status('statusCode' in error && isNumber(error.statusCode) ? error.statusCode : 400).json({ error: invalid });
        return;
      }
      next(error);
    }
  });
};
