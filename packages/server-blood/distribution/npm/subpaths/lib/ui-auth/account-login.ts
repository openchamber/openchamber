import crypto from 'node:crypto';
import { z } from 'zod';
import { appendCookie, buildCookie, readCookie } from '../../auth-cookie.js';
import { accountsEnabled } from '../openchamber-account/endpoint.js';
import { ACCOUNT_LOGIN_CALLBACK_PATH } from '../openchamber-account/host-endpoints.js';
import { answerAccountsOff } from '../openchamber-account/off-switch.js';
import { ACCOUNT_BROWSER_STEP_PARAM, browserDeviceRequest, createAccountBrowserStep } from './account-browser.js';
import { getCurrentRequestOrigin } from './ui-passkeys.js';
import type { RequestAccount } from '../../../contracts/lib/client-auth/client-connections.js';
import type { Request, Response } from '../../../contracts/lib/shared/http-contracts.js';
import type * as API from '../../../contracts/lib/ui-auth/account-login.js';

interface Transaction { state: string; verifier: string; returnPath: string; browserKeys: string[]; createdAt: number }
const cookieName = 'oc_account_login';
const errorParam = 'account_login_error';
const base = 'http://return.invalid';
const lifetime = 600000;
const text = z.string().catch('');
const query = z.string().min(1).max(2048);
const browserKeys = z.string().max(256).transform(value => value.split(',').filter(key => /^[A-Za-z0-9_-]{43}$/.test(key)).slice(0, 4)).catch([]);
const token = (bytes: number) => crypto.randomBytes(bytes).toString('base64url');
function originOf(value: string | null | undefined) {
  const url = value ? URL.parse(value) : null;
  return url && ['https:', 'http:'].includes(url.protocol) ? url.origin : null;
}
const isSecure = (req: Request) => req.secure || text.parse(req.headers['x-forwarded-proto']).split(',')[0]?.trim().toLowerCase() === 'https';
const pathOf = ({ pathname, search, hash }: URL) => `${pathname}${search}${hash}`;
export const safeReturnPath: typeof API.safeReturnPath = value => {
  const url = value && /^\/(?![/\\])/.test(value) ? URL.parse(value, base) : null;
  if (!url || url.origin !== base || url.pathname.startsWith('/auth/')) return '/';
  url.searchParams.delete(errorParam);
  url.searchParams.delete(ACCOUNT_BROWSER_STEP_PARAM);
  return pathOf(url);
};
function withParam(path: string, name: string, value: string) {
  const url = new URL(path, base);
  url.searchParams.set(name, value);
  return pathOf(url);
}
function sameSecret(left: string, right: string) {
  const [a, b] = [Buffer.from(left), Buffer.from(right)];
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
export const registerAccountLoginRoutes: typeof API.registerAccountLoginRoutes = (app, {
  accountLogin, advertisedOrigins, classifyRequestScope, uiSessionsEnabled, issueUiSession, issueTunnelSession, authorizeTunnelAccounts, now = Date.now,
}) => {
  if (!accountsEnabled()) return answerAccountsOff(app, '/auth/account');
  const isCurrent = ({ accountId, accessEpoch }: RequestAccount) => accountLogin.isCurrent(accountId, accessEpoch);
  const holds = (account: RequestAccount) => account.browserDeviceId !== undefined && isCurrent(account)
    && accountLogin.browsers.wasLive(account.accountId, account.browserDeviceId);
  authorizeTunnelAccounts?.(holds);
  const transactions = new Map<string, Transaction>();
  const browserStep = createAccountBrowserStep({
    browsers: accountLogin.browsers, isCurrent, isSecureRequest: isSecure, now, issueUiSession,
    issueTunnelSession: (req, res, account) => issueTunnelSession(req, res, account, () => holds(account)),
  });
  browserStep.register(app);
  const cookie = (req: Request, value: string, maxAge: number) =>
    buildCookie({ name: cookieName, value, path: '/auth/account', sameSite: 'Lax', maxAge, secure: isSecure(req) });
  function remember(transaction: Transaction) {
    for (const [id, { createdAt }] of transactions) if (createdAt <= now() - lifetime) transactions.delete(id);
    for (const id of transactions.keys()) {
      if (transactions.size < 64) break;
      transactions.delete(id);
    }
    const id = token(24);
    transactions.set(id, transaction);
    return id;
  }
  function take(req: Request) {
    const id = readCookie(req.headers.cookie, cookieName);
    const transaction = transactions.get(id);
    transactions.delete(id);
    return transaction && transaction.createdAt > now() - lifetime ? transaction : null;
  }
  function finish(req: Request, res: Response, location: string) {
    appendCookie(res, cookie(req, '', 0));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.redirect(302, location);
  }
  async function complete(req: Request, res: Response) {
    const transaction = take(req);
    const { data: state } = query.safeParse(req.query.state);
    const fail = (code: 'expired' | 'cancelled' | 'not_owner' | 'rejected' | 'unavailable') => withParam(transaction?.returnPath ?? '/', errorParam, code);
    if (!transaction || !state || !sameSecret(state, transaction.state)) return fail('expired');
    const { data: code } = query.safeParse(req.query.code);
    if (!code) return fail('cancelled');
    const target = accountLogin.target();
    if (!target) return fail('unavailable');
    const { accountId, apiUrl, instanceId } = target;
    const { returnPath, verifier } = transaction;
    const known = accountLogin.browsers.find(accountId, apiUrl, transaction.browserKeys);
    const redeemed = await accountLogin.redeem(code, verifier, known ? null : browserDeviceRequest(text.parse(req.headers['user-agent'])));
    if (redeemed.status === 'unavailable') return fail('unavailable');
    if (redeemed.status === 'rejected' || redeemed.account.id !== accountId) return fail('rejected');
    if (redeemed.access !== 'owner') return fail('not_owner');
    const tunnel = ['tunnel', 'unknown-public'].includes(classifyRequestScope(req));
    if (!tunnel && !uiSessionsEnabled()) return returnPath;
    const created = redeemed.browserDevice ? { ...redeemed.browserDevice, keyId: null } : null;
    const device = known ? { id: known.deviceId, token: known.token, keyId: known.keyId } : created;
    if (!device) return fail('unavailable');
    const account = { accountId, accessEpoch: redeemed.account.accessEpoch };
    appendCookie(res, browserStep.open(req, { account, tunnel, returnPath, instanceId, apiUrl, device }));
    return withParam(returnPath, ACCOUNT_BROWSER_STEP_PARAM, 'browser');
  }
  app.get('/auth/account/start', async (req, res, next) => {
    try {
      const target = accountLogin.target();
      res.setHeader('Cache-Control', 'no-store');
      if (!target) return res.status(404).json({ error: 'account_login_unavailable' });
      const origin = originOf(getCurrentRequestOrigin(req));
      if (!origin || !(await advertisedOrigins(req)).map(originOf).includes(origin)) {
        return res.status(400).json({ error: 'account_login_origin_not_advertised' });
      }
      const state = token(24);
      const verifier = token(32);
      const id = remember({ state, verifier, returnPath: safeReturnPath(query.safeParse(req.query.return).data),
        browserKeys: browserKeys.parse(req.query.browser), createdAt: now() });
      const url = new URL('/v1/auth/instance-login', target.apiUrl);
      url.searchParams.set('instance', target.instanceId);
      url.searchParams.set('redirect_uri', `${origin}${ACCOUNT_LOGIN_CALLBACK_PATH}`);
      url.searchParams.set('state', state);
      url.searchParams.set('code_challenge', crypto.createHash('sha256').update(verifier).digest('base64url'));
      res.setHeader('Set-Cookie', cookie(req, id, lifetime / 1000));
      res.setHeader('Referrer-Policy', 'no-referrer');
      return res.redirect(302, url.toString());
    } catch (error) { next(error); }
  });
  app.get(ACCOUNT_LOGIN_CALLBACK_PATH, async (req, res, next) => {
    try { finish(req, res, await complete(req, res)); } catch (error) { next(error); }
  });
};
