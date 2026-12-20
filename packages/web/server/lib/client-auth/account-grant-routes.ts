import { accountsEnabled } from '../openchamber-account/endpoint.js';
import { answerAccountsOff } from '../openchamber-account/off-switch.js';
import { createAccountGrantRedeemer } from './account-grant.js';
import { REDEEM_RATE_LIMIT_MAX_ATTEMPTS } from './redeem-rate-limit.js';
import type { AccountGrantRedemptionInput, VerifyAccountGrant } from './account-grant.js';
import type { ClientInput, CreatedClient } from './contracts.js';
import type { RedeemRateLimiter } from './redeem-rate-limit.js';
import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';

const INVALID_CONNECT_GRANT = 'Invalid or expired connect grant';
const ACCOUNT_GRANT_RATE_LIMIT_SUBJECT = 'account-grant';

const ACCOUNT_GRANT_FAILURES = {
  invalid_grant: { status: 400, error: INVALID_CONNECT_GRANT },
  rejected: { status: 401, error: INVALID_CONNECT_GRANT },
  not_signed_in: { status: 409, error: 'account_required' },
  no_access: { status: 403, error: 'no_access' },
  unreachable: { status: 502, error: 'account_service_unreachable' },
} as const;
const MACHINE_ACCESS_OFF = { error: 'This computer does not let your other machines use it. A person there can turn it on in Settings › Machines.', code: 'machine_access_off' };

interface AccountGrantRouteDependencies {
  express: ExpressFactory;
  createClient: (input: ClientInput) => Promise<CreatedClient>;
  verifyAccountGrant?: VerifyAccountGrant | undefined;
  refusesClientKind?: (kind: string) => boolean;
  accountHubsAllowed?: () => boolean;
  rateLimiter: RedeemRateLimiter;
  requestIp: (req: Request) => string;
  readBody: (req: Request) => AccountGrantRedemptionInput | undefined;
  requestOrigin: (req: Request) => string | null;
  removeClientPushDevices: (clientIds: string[]) => Promise<void>;
  reconcileRelay: () => Promise<void>;
  getServerLabel: () => string;
}

export const registerAccountGrantRoutes = (app: Application, dependencies: AccountGrantRouteDependencies) => {
  if (!accountsEnabled()) {
    answerAccountsOff(app, '/api/client-auth/account-grant');
    return;
  }
  const { express, rateLimiter, requestIp, readBody, requestOrigin, removeClientPushDevices, reconcileRelay, getServerLabel } = dependencies;
  const redeemAccountGrant = createAccountGrantRedeemer({
    createClient: dependencies.createClient,
    verifyAccountGrant: dependencies.verifyAccountGrant,
    refusesClientKind: dependencies.refusesClientKind,
    accountHubsAllowed: dependencies.accountHubsAllowed,
  });
  const rateLimitKey = (req: Request) => `${requestIp(req)}:${ACCOUNT_GRANT_RATE_LIMIT_SUBJECT}`;

  app.post('/api/client-auth/account-grant/redeem', express.json({ limit: '64kb' }), async (req, res, next) => {
    try {
      const rateLimit = rateLimiter.check(rateLimitKey(req));
      res.setHeader('X-RateLimit-Limit', REDEEM_RATE_LIMIT_MAX_ATTEMPTS);
      res.setHeader('X-RateLimit-Remaining', rateLimit.remaining);
      res.setHeader('X-RateLimit-Reset', rateLimit.reset);
      if (!rateLimit.allowed) {
        res.setHeader('Retry-After', rateLimit.retryAfter);
        return res.status(429).json({ error: INVALID_CONNECT_GRANT });
      }
      const body = readBody(req);
      const result = await redeemAccountGrant({
        grant: body?.grant,
        clientLabel: body?.clientLabel,
        clientKind: body?.clientKind,
        deviceName: body?.deviceName,
        devicePlatform: body?.devicePlatform,
        deviceModel: body?.deviceModel,
        appVersion: body?.appVersion,
        usesRelay: body?.usesRelay,
        dedupeKey: body?.dedupeKey,
        hubServerId: body?.hubServerId,
        proof: body?.proof,
      });
      if (result.status === 'refused') return res.status(403).json({ error: 'device_proof_refused', code: result.code });
      if (result.status === 'machine_access_off') return res.status(403).json(MACHINE_ACCESS_OFF);
      if (result.status !== 'ok') {
        const failure = ACCOUNT_GRANT_FAILURES[result.status];
        return res.status(failure.status).json({ error: failure.error });
      }
      rateLimiter.clear(rateLimitKey(req));
      const { client, token, replacedClientIds } = result.created;
      if (replacedClientIds.length > 0) {
        await removeClientPushDevices(replacedClientIds).catch((error) => {
          console.warn('Failed to remove push registrations of a replaced client:', error instanceof Error ? error.message : error);
        });
      }
      void reconcileRelay();
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        server: {
          label: getServerLabel(),
          url: requestOrigin(req),
          fingerprint: null,
        },
        client,
        clientToken: token,
      });
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'account_access_revoked') {
        return res.status(403).json({ code: error.code, error: error.message });
      }
      next(error);
    }
  });
};
