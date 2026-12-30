import { isNumber, isString } from '../shared/object-guards.js';
import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';
import type { GetServerId } from '../server-frame/server-identity.js';
import { readServerIdentity } from '../server-frame/server-identity.js';
import type { createClientPushAccess } from '../notifications/client-push-access.js';
import type { RedemptionInput } from './contracts.js';
import type { createClientPairingRuntime } from './pairing.js';
import { REDEEM_RATE_LIMIT_MAX_ATTEMPTS } from './redeem-rate-limit.js';
import type { RedeemRateLimiter } from './redeem-rate-limit.js';

const MAX_RATE_LIMIT_SUBJECT_LENGTH = 128;
const INVALID_PAIRING = 'Invalid or expired pairing session';

interface PairingRedemptionDependencies {
  express: ExpressFactory;
  clientPairingRuntime: ReturnType<typeof createClientPairingRuntime>;
  rateLimiter: RedeemRateLimiter;
  requestIp: (req: Request) => string;
  readBody: (req: Request) => RedemptionInput | undefined;
  requestOrigin: (req: Request) => string | null;
  removeClientPushDevices: ReturnType<typeof createClientPushAccess>['removeDevicesOfClients'];
  reconcileRelay: () => Promise<void>;
  getServerLabel: () => string;
  getServerId: GetServerId;
}

const hasErrorDetails = (value: unknown): value is { message?: unknown; statusCode?: unknown } => value != null;

export const registerPairingRedemptionRoute = (app: Application, {
  express, clientPairingRuntime, rateLimiter, requestIp, readBody, requestOrigin,
  removeClientPushDevices, reconcileRelay, getServerLabel, getServerId,
}: PairingRedemptionDependencies) => {
  const rateLimitKey = (req: Request) => {
    const pairingId = readBody(req)?.pairingId;
    const subject = isString(pairingId) ? pairingId.trim() : '';
    if (subject.length > MAX_RATE_LIMIT_SUBJECT_LENGTH) return `${requestIp(req)}:oversized`;
    return `${requestIp(req)}:${subject || 'missing'}`;
  };

  app.post('/api/client-auth/pairing/redeem', express.json({ limit: '64kb' }), async (req, res, next) => {
    try {
      const rateLimit = rateLimiter.check(rateLimitKey(req));
      res.setHeader('X-RateLimit-Limit', REDEEM_RATE_LIMIT_MAX_ATTEMPTS);
      res.setHeader('X-RateLimit-Remaining', rateLimit.remaining);
      res.setHeader('X-RateLimit-Reset', rateLimit.reset);
      if (!rateLimit.allowed) {
        res.setHeader('Retry-After', rateLimit.retryAfter);
        return res.status(429).json({ error: INVALID_PAIRING });
      }
      const body = readBody(req);
      const result = await clientPairingRuntime.redeemPairingSession({
        pairingId: body?.pairingId,
        secret: body?.secret,
        clientLabel: body?.clientLabel,
        clientKind: body?.clientKind,
        deviceName: body?.deviceName,
        devicePlatform: body?.devicePlatform,
        deviceModel: body?.deviceModel,
        appVersion: body?.appVersion,
        dedupeKey: body?.dedupeKey,
        hubServerId: body?.hubServerId,
      });
      rateLimiter.clear(rateLimitKey(req));
      if (result.replacedClientIds?.length) {
        await removeClientPushDevices(result.replacedClientIds).catch((error) => {
          console.warn('Failed to remove push registrations of a replaced client:', error?.message ?? error);
        });
      }
      void reconcileRelay();
      const identity = await readServerIdentity(getServerId);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        server: {
          label: getServerLabel(),
          url: requestOrigin(req),
          fingerprint: result.pairing?.fingerprint || null,
        },
        client: result.client,
        clientToken: result.token,
        ...identity,
      });
    } catch (error) {
      if (hasErrorDetails(error) && error.message === INVALID_PAIRING) {
        res.status(isNumber(error.statusCode) ? error.statusCode : 400).json({ error: INVALID_PAIRING });
        return;
      }
      next(error);
    }
  });
};
