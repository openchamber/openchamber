import { accountsEnabled } from '../openchamber-account/endpoint.js';
import { answerAccountsOff } from '../openchamber-account/off-switch.js';
import crypto from 'crypto';
import { z } from 'zod';
import type { Application, Request, Response } from '../shared/http-contracts.js';
import type { AccountLogin } from '../openchamber-account/server.js';
import type { RequestAccount } from '../client-auth/client-connections.js';
import { ACCOUNT_LOGIN_CALLBACK_PATH } from '../openchamber-account/host-endpoints.js';
import { resolveBasePath, withBasePath } from '../shared/base-path.js';
import { getCurrentRequestOrigin } from './ui-passkeys.js';
import { ACCOUNT_BROWSER_STEP_PARAM, browserDeviceRequest, createAccountBrowserStep, type BrowserSessionAccount } from './account-browser.js';

const ACCOUNT_LOGIN_START_PATH = '/auth/account/start';
const ACCOUNT_LOGIN_ERROR_PARAM = 'account_login_error';
const TRANSACTION_COOKIE = 'oc_account_login';
const TRANSACTION_COOKIE_PATH = '/auth/account';
const TRANSACTION_TTL_MS = 10 * 60 * 1000;
const MAX_TRANSACTIONS = 64;
const RETURN_BASE = 'http://return.invalid';

type AccountLoginError = 'expired' | 'cancelled' | 'not_owner' | 'rejected' | 'unavailable';

interface Transaction {
  state: string;
  verifier: string;
  returnPath: string;
  browserKeys: string[];
  createdAt: number;
}

interface AccountLoginRouteDependencies {
  accountLogin: AccountLogin;
  advertisedOrigins: (req: Request) => Promise<Array<string | null | undefined>>;
  classifyRequestScope: (req: Request) => 'local' | 'tunnel' | 'unknown-public';
  uiSessionsEnabled: () => boolean;
  issueUiSession: (req: Request, res: Response, account: BrowserSessionAccount) => Promise<boolean>;
  issueTunnelSession: (req: Request, res: Response, account: BrowserSessionAccount, isAuthorized: () => boolean) => Promise<boolean>;
  authorizeTunnelAccounts?: (isAuthorized: (account: RequestAccount) => boolean) => void;
  now?: () => number;
}

const queryText = z.string().min(1).max(2048);
const browserKeysQuery = z.string().max(256).transform((value) => value.split(',').filter((key) => /^[A-Za-z0-9_-]{43}$/.test(key)).slice(0, 4)).catch([]);
const setCookieHeader = z.union([z.string().transform((value) => [value]), z.array(z.string())]).catch([]);

const randomToken = (bytes: number) => crypto.randomBytes(bytes).toString('base64url');

const originOf = (value: string | null | undefined) => {
  const parsed = value ? URL.parse(value) : null;
  return parsed && (parsed.protocol === 'https:' || parsed.protocol === 'http:') ? parsed.origin : null;
};

const isSecureRequest = (req: Request) => req.secure
  || z.string().catch('').parse(req.headers['x-forwarded-proto']).split(',')[0]?.trim().toLowerCase() === 'https';

const readCookie = (req: Request, name: string) => {
  for (const segment of z.string().catch('').parse(req.headers.cookie).split(';')) {
    const [key, ...rest] = segment.split('=');
    if (key?.trim() === name) return rest.join('=').trim();
  }
  return '';
};

const transactionCookie = (req: Request, value: string, maxAgeSeconds: number, path = TRANSACTION_COOKIE_PATH) => [
  `${TRANSACTION_COOKIE}=${value}`,
  `Path=${path}`,
  'HttpOnly',
  'SameSite=Lax',
  `Max-Age=${maxAgeSeconds}`,
  ...(isSecureRequest(req) ? ['Secure'] : []),
].join('; ');

const appendCookie = (res: Response, cookie: string) => {
  res.setHeader('Set-Cookie', [...setCookieHeader.parse(res.getHeader('Set-Cookie')), cookie]);
};

export const safeReturnPath = (value: string | undefined) => {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/';
  const url = URL.parse(value, RETURN_BASE);
  if (!url || url.origin !== RETURN_BASE || url.pathname.startsWith('/auth/')) return '/';
  url.searchParams.delete(ACCOUNT_LOGIN_ERROR_PARAM);
  url.searchParams.delete(ACCOUNT_BROWSER_STEP_PARAM);
  return `${url.pathname}${url.search}${url.hash}`;
};

const withParam = (returnPath: string, name: string, value: string) => {
  const url = new URL(returnPath, RETURN_BASE);
  url.searchParams.set(name, value);
  return `${url.pathname}${url.search}${url.hash}`;
};

const withError = (returnPath: string, code: AccountLoginError) => withParam(returnPath, ACCOUNT_LOGIN_ERROR_PARAM, code);

const sameSecret = (left: string, right: string) => {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

export const registerAccountLoginRoutes = (app: Application, dependencies: AccountLoginRouteDependencies) => {
  if (!accountsEnabled()) {
    answerAccountsOff(app, '/auth/account');
    return;
  }
  const { accountLogin, advertisedOrigins, classifyRequestScope, uiSessionsEnabled, issueUiSession, issueTunnelSession, authorizeTunnelAccounts, now = Date.now } = dependencies;
  const tunnelAccountHolds = (account: RequestAccount) => account.browserDeviceId !== undefined
    && accountLogin.isCurrent(account.accountId, account.accessEpoch) && accountLogin.browsers.wasLive(account.accountId, account.browserDeviceId);
  authorizeTunnelAccounts?.(tunnelAccountHolds);
  const basePath = resolveBasePath(process.env);
  const appRoot = withBasePath(basePath, '/');
  const transactionCookiePath = withBasePath(basePath, TRANSACTION_COOKIE_PATH);
  const transactions = new Map<string, Transaction>();
  const browserStep = createAccountBrowserStep({
    browsers: accountLogin.browsers,
    isCurrent: (account) => accountLogin.isCurrent(account.accountId, account.accessEpoch),
    isSecureRequest,
    now,
    issueUiSession,
    issueTunnelSession: (req, res, account) => issueTunnelSession(req, res, account, () => tunnelAccountHolds(account)),
  });
  browserStep.register(app);

  const sweep = () => {
    const cutoff = now() - TRANSACTION_TTL_MS;
    for (const [id, transaction] of transactions) {
      if (transaction.createdAt <= cutoff) transactions.delete(id);
    }
    while (transactions.size >= MAX_TRANSACTIONS) {
      const oldest = transactions.keys().next().value;
      if (oldest === undefined) break;
      transactions.delete(oldest);
    }
  };

  const takeTransaction = (req: Request) => {
    const id = readCookie(req, TRANSACTION_COOKIE);
    const transaction = id ? transactions.get(id) : undefined;
    if (!transaction) return null;
    transactions.delete(id);
    return transaction.createdAt > now() - TRANSACTION_TTL_MS ? transaction : null;
  };

  const finish = (req: Request, res: Response, location: string) => {
    appendCookie(res, transactionCookie(req, '', 0, transactionCookiePath));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.redirect(302, location);
  };

  app.get(ACCOUNT_LOGIN_START_PATH, async (req, res, next) => {
    try {
      const target = accountLogin.target();
      res.setHeader('Cache-Control', 'no-store');
      if (!target) return res.status(404).json({ error: 'account_login_unavailable' });
      const origin = originOf(getCurrentRequestOrigin(req));
      const advertised = new Set((await advertisedOrigins(req)).map(originOf));
      if (!origin || !advertised.has(origin)) return res.status(400).json({ error: 'account_login_origin_not_advertised' });

      sweep();
      const id = randomToken(24);
      const state = randomToken(24);
      const verifier = randomToken(32);
      const requestedReturnPath = safeReturnPath(queryText.safeParse(req.query.return).data);
      transactions.set(id, {
        state, verifier, returnPath: requestedReturnPath === '/' ? appRoot : requestedReturnPath, browserKeys: browserKeysQuery.parse(req.query.browser), createdAt: now(),
      });

      const url = new URL('/v1/auth/instance-login', target.apiUrl);
      url.searchParams.set('instance', target.instanceId);
      url.searchParams.set('redirect_uri', `${origin}${withBasePath(basePath, ACCOUNT_LOGIN_CALLBACK_PATH)}`);
      url.searchParams.set('state', state);
      url.searchParams.set('code_challenge', crypto.createHash('sha256').update(verifier).digest('base64url'));
      res.setHeader('Set-Cookie', transactionCookie(req, id, TRANSACTION_TTL_MS / 1000, transactionCookiePath));
      res.setHeader('Referrer-Policy', 'no-referrer');
      return res.redirect(302, url.toString());
    } catch (error) {
      next(error);
    }
  });

  app.get(ACCOUNT_LOGIN_CALLBACK_PATH, async (req, res, next) => {
    try {
      const transaction = takeTransaction(req);
      const state = queryText.safeParse(req.query.state);
      if (!transaction || !state.success || !sameSecret(state.data, transaction.state)) {
        return finish(req, res, withError(transaction?.returnPath ?? appRoot, 'expired'));
      }
      const code = queryText.safeParse(req.query.code);
      if (!code.success) return finish(req, res, withError(transaction.returnPath, 'cancelled'));

      const target = accountLogin.target();
      if (!target) return finish(req, res, withError(transaction.returnPath, 'unavailable'));
      const known = accountLogin.browsers.find(target.accountId, target.apiUrl, transaction.browserKeys);
      const redeemed = await accountLogin.redeem(code.data, transaction.verifier, known ? null : browserDeviceRequest(z.string().catch('').parse(req.headers['user-agent'])));
      if (redeemed.status === 'unavailable') return finish(req, res, withError(transaction.returnPath, 'unavailable'));
      if (redeemed.status === 'rejected' || redeemed.account.id !== target.accountId) return finish(req, res, withError(transaction.returnPath, 'rejected'));
      if (redeemed.access !== 'owner') return finish(req, res, withError(transaction.returnPath, 'not_owner'));

      const scope = classifyRequestScope(req);
      const tunnel = scope === 'tunnel' || scope === 'unknown-public';
      if (!tunnel && !uiSessionsEnabled()) return finish(req, res, transaction.returnPath);
      const device = known ? { id: known.deviceId, token: known.token, keyId: known.keyId } : redeemed.browserDevice ? { ...redeemed.browserDevice, keyId: null } : null;
      if (!device) return finish(req, res, withError(transaction.returnPath, 'unavailable'));
      appendCookie(res, browserStep.open(req, {
        account: { accountId: redeemed.account.id, accessEpoch: redeemed.account.accessEpoch },
        tunnel, returnPath: transaction.returnPath, instanceId: target.instanceId, apiUrl: target.apiUrl, device,
      }));
      return finish(req, res, withParam(transaction.returnPath, ACCOUNT_BROWSER_STEP_PARAM, 'browser'));
    } catch (error) {
      next(error);
    }
  });
};
