import { accountsEnabled } from '../openchamber-account/endpoint.js';
import { answerAccountsOff } from '../openchamber-account/off-switch.js';
import { createAccountGrantRedeemer } from './account-grant.js';
import { REDEEM_RATE_LIMIT_MAX_ATTEMPTS } from './redeem-rate-limit.js';
import type { registerAccountGrantRoutes as Register } from '../../../contracts/lib/client-auth/account-grant-routes.js';

const invalid = 'Invalid or expired connect grant';
const failure = {
  invalid_grant: [400, invalid],
  rejected: [401, invalid],
  not_signed_in: [409, 'account_required'],
  no_access: [403, 'no_access'],
  unreachable: [502, 'account_service_unreachable'],
} as const;

export const registerAccountGrantRoutes: typeof Register = (app, deps) => {
  const prefix = '/api/client-auth/account-grant';
  if (!accountsEnabled()) return answerAccountsOff(app, prefix);
  const redeem = createAccountGrantRedeemer(deps);
  const { express, rateLimiter, requestIp, requestOrigin, getServerLabel, readBody, removeClientPushDevices, reconcileRelay } = deps;
  app.post(`${prefix}/redeem`, express.json({ limit: '64kb' }), async (req, res, next) => {
    try {
      const subject = () => `${requestIp(req)}:account-grant`;
      const attempt = rateLimiter.check(subject());
      res.setHeader('X-RateLimit-Limit', REDEEM_RATE_LIMIT_MAX_ATTEMPTS);
      res.setHeader('X-RateLimit-Remaining', attempt.remaining);
      res.setHeader('X-RateLimit-Reset', attempt.reset);
      if (!attempt.allowed) {
        res.setHeader('Retry-After', attempt.retryAfter);
        return res.status(429).json({ error: invalid });
      }
      const result = await redeem(readBody(req) ?? {});
      if (result.status === 'refused') return res.status(403).json({ error: 'device_proof_refused', code: result.code });
      if (result.status === 'machine_access_off') return res.status(403).json({
        error: 'This computer does not let your other machines use it. A person there can turn it on in Settings › Machines.',
        code: result.status,
      });
      if (result.status !== 'ok') {
        const [status, error] = failure[result.status];
        return res.status(status).json({ error });
      }
      rateLimiter.clear(subject());
      const { replacedClientIds, client, token } = result.created;
      if (replacedClientIds.length) {
        await removeClientPushDevices(replacedClientIds).catch(error =>
          console.warn('Failed to remove push registrations of a replaced client:', error instanceof Error ? error.message : error));
      }
      void reconcileRelay();
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, server: { label: getServerLabel(), url: requestOrigin(req), fingerprint: null }, client, clientToken: token });
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'account_access_revoked') {
        return res.status(403).json({ code: error.code, error: error.message });
      }
      next(error);
    }
  });
};
