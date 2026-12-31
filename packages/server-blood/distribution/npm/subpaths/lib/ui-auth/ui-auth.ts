import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { appendCookie, buildCookie } from '../../auth-cookie.js';
import { binding } from '../../native.js';
import { answerPendingAccountAccess, rememberRequestAccount, rememberRequestClient, requestAccountOf } from '../client-auth/client-connections.js';
import { hasRelayProvenance } from '../relay/provenance.js';
import { openChamberDataDir } from '../shared/data-dir.js';
import { hasProperties, isNumber, isString } from '../shared/object-guards.js';
import { checkAccountClaims, endedSessionCookies, lockedAccountLogin, markBrowserRemoved, sessionClaimsOf, type SessionAccount } from './account-session.js';
import { getBearerTokenFromRequest } from './bearer-token.js';
import { admitLoginAttempt, clearRateLimit, disposeLoginRateLimit, recordFailedAttempt, startRateLimitCleanup } from './login-rate-limit.js';
import { createSessionAnswer } from './session-answer.js';
import { sessionCookieNameForRequest } from './session-cookie.js';
import { sendSessionStatus } from './session-status-response.js';
import { createUiPasskeys } from './ui-passkeys.js';
import { canUseUrlAuthTokenForRequest, type UrlAuthScope } from './url-auth-paths.js';
import { createUrlAuthTokens } from './url-auth-tokens.js';
import type { Request, RequestHandler, Response } from '../../../contracts/lib/shared/http-contracts.js';
import type * as API from '../../../contracts/lib/ui-auth/ui-auth.js';
export { getBearerTokenFromRequest } from './bearer-token.js';
export type { AuthContext, ClientAuthentication, UiAuthOptions } from '../../../contracts/lib/ui-auth/ui-auth.js';

type Auth = ReturnType<typeof API.createUiAuth>;
type AuthRequest = Parameters<Auth['resolveAuthContext']>[0];
type CookieResponse = Parameters<Auth['resolveAuthContext']>[1];
interface Access { allowClientAuth?: boolean | undefined; allowUrlToken?: boolean | undefined }
const clientContext = binding<(auth: API.ClientAuthentication) => API.AuthContext & { token: string; clientId: string | null }>('uiAuth.client');
const hour = 3600000;
const loadJose = () => import('jose');
export const readSessionTtlMs: typeof API.readSessionTtlMs = (raw, unitMs, fallbackMs) => {
  const value = Number(String(raw ?? '').trim());
  return Number.isFinite(value) && value > 0 ? Math.round(value * unitMs) : fallbackMs;
};
const sessionTtl = readSessionTtlMs(process.env.OPENCHAMBER_UI_SESSION_TTL_HOURS, hour, 12 * hour);
const trustedTtl = readSessionTtlMs(process.env.OPENCHAMBER_UI_TRUSTED_SESSION_TTL_DAYS, 24 * hour, 168 * hour);
const secretFile = path.join(openChamberDataDir(), 'jwt-secret');
const encode = (secret: string) => new TextEncoder().encode(secret);
const messageOf = <T>(error: T) => hasProperties(error) ? error.message : undefined;
function writeSecret() {
  const secret = randomBytes(32).toString('hex');
  fs.mkdirSync(path.dirname(secretFile), { recursive: true });
  fs.writeFileSync(secretFile, secret, { mode: 0o600 });
  return encode(secret);
}
function readSecret() {
  const { OPENCODE_JWT_SECRET: fixed } = process.env;
  if (fixed) return encode(fixed);
  try {
    if (fs.existsSync(secretFile)) return encode(fs.readFileSync(secretFile, 'utf8').trim());
  } catch (error) { console.warn('[JWT] Failed to read secret file:', messageOf(error)); }
  try {
    const secret = writeSecret();
    console.log('[JWT] Generated and persisted new secret to', secretFile);
    return secret;
  } catch (error) {
    console.warn('[JWT] Failed to persist secret:', messageOf(error));
    return encode(randomBytes(32).toString('hex'));
  }
}
const bodyOf = ({ body }: Request) => hasProperties(body) ? body : undefined;
const isSecure = ({ secure, headers }: AuthRequest) => {
  const forwarded = headers['x-forwarded-proto'];
  return !!secure || (isString(forwarded) && forwarded.split(',')[0]?.trim().toLowerCase() === 'https');
};
function cookieOf({ headers }: AuthRequest, name: string) {
  let found = '';
  for (const part of (headers.cookie ?? '').split(';')) {
    const [key = '', ...rest] = part.split('=');
    if (key.trim() !== name) continue;
    found = rest.join('=').trim();
    try { found = decodeURIComponent(found); } catch { continue; }
  }
  return found;
}
function urlTokenOf({ query, url }: AuthRequest) {
  const given = [query?.oc_url_token].flat()[0];
  const token = isString(given) ? given : url === undefined ? null : URL.parse(url, 'http://localhost')?.searchParams.get('oc_url_token');
  return token?.trim() || null;
}
function scopeOf(req: Request): UrlAuthScope | null | undefined {
  const value = [bodyOf(req)?.scope ?? req.query?.scope].flat()[0];
  if (value === undefined || value === null || value === '') return null;
  const id = isString(value) ? /^guest:([a-z][a-z0-9-]*)$/.exec(value.trim())?.[1] : undefined;
  return id === undefined ? undefined : { kind: 'guest', id };
}
const normalize = (value: API.UiAuthOptions['password']) => isString(value) ? value.normalize().trim() : '';
const locked = { error: 'Client authentication required', locked: true, clientAuthRequired: true };
const hash = (password: string, salt: Buffer) => scryptSync(password, salt, 64);
export const createUiAuth: typeof API.createUiAuth = ({
  password, cookieName = 'oc_ui_session', sessionTtlMs = sessionTtl, trustedSessionTtlMs = trustedTtl, readSettingsFromDiskMigrated,
  clientAuthController = null, requireClientAuth = false, accountLogin = null, getServerId = async () => null,
} = {}) => {
  const answerSession = createSessionAnswer({ clientAuthController, getServerId });
  const expected = normalize(password);
  const urlTokens = createUrlAuthTokens();
  const stopRevocations = clientAuthController?.subscribeRevoked?.(urlTokens.revokeClient);
  const accountLoginStatus = () => ({ available: accountLogin?.target() != null });
  const cookieNameOf = (req: AuthRequest) => sessionCookieNameForRequest(req, cookieName);
  function cookie(req: AuthRequest, value: string, ttlMs: number) {
    const maxAge = Math.max(0, Math.floor(ttlMs / 1000));
    const expires = new Date(maxAge && Date.now() + maxAge * 1000).toUTCString();
    return buildCookie({ name: cookieNameOf(req), value: encodeURIComponent(value), path: '/', maxAge, expires, secure: isSecure(req) });
  }
  function urlEntry(req: AuthRequest) {
    const entry = urlTokens.find(urlTokenOf(req));
    return entry && canUseUrlAuthTokenForRequest(req, entry.scope) ? entry : null;
  }
  function urlAuthClientOf(req: AuthRequest) {
    const entry = urlEntry(req);
    return entry && urlTokens.authenticationOf(entry);
  }
  function remember(req: AuthRequest, auth: API.ClientAuthentication) {
    rememberRequestClient(req, auth.client?.id ? `client:${auth.client.id}` : auth.sessionToken);
    return auth;
  }
  async function authenticateUrl(req: AuthRequest) {
    const entry = urlEntry(req);
    if (!entry) return null;
    const { issuedTo, sessionToken } = entry;
    const id = issuedTo?.client?.id ?? (sessionToken.startsWith('client:') ? sessionToken.slice(7) : null);
    if (id === null ? hasRelayProvenance(req) : clientAuthController?.isClientUsable && !await clientAuthController.isClientUsable(id)) return null;
    const account = issuedTo?.account;
    if (account) {
      if (!(await checkAccountClaims(account, accountLogin)).valid) return null;
      rememberRequestAccount(req, account);
    }
    return remember(req, urlTokens.authenticationOf(entry));
  }
  async function authenticateBearer(req: AuthRequest) {
    const token = getBearerTokenFromRequest(req);
    if (!token) return null;
    const auth = await Promise.resolve(clientAuthController).then(client => client?.authenticateBearerToken?.(token, req)).catch(() => null);
    return auth?.ok ? remember(req, auth) : null;
  }
  const authenticateClient = async (req: AuthRequest, allowUrlToken = true) => (allowUrlToken && await authenticateUrl(req)) || authenticateBearer(req);
  async function clientCredential(req: AuthRequest, sessionValid = async () => false) {
    const url = await authenticateUrl(req);
    if (url) return { clientId: url.client?.id ?? null };
    if (await sessionValid()) return { clientId: null };
    const auth = await authenticateBearer(req);
    return auth && { clientId: auth.client?.id ?? auth.clientId ?? null };
  }
  function issueUrlToken(res: Response, ...args: Parameters<typeof urlTokens.issue>) {
    res.setHeader('Cache-Control', 'no-store');
    return res.json(urlTokens.issue(...args));
  }
  if (!expected) {
    const needsClient = (req: AuthRequest) => requireClientAuth || hasRelayProvenance(req);
    const deny = (req: Request, res: Response) => { if (!answerPendingAccountAccess(req, res)) res.status(401).json(locked); };
    const refuse = (_req: Request, res: Response) => { res.status(400).json({ error: 'UI password not configured' }); };
    function sessionToken(req: AuthRequest, res: CookieResponse) {
      const existing = cookieOf(req, cookieNameOf(req));
      if (existing) return existing;
      const token = randomBytes(32).toString('base64url');
      const header = cookie(req, token, sessionTtlMs);
      if (!res) throw new TypeError("Cannot read properties of null (reading 'setHeader')");
      res.setHeader('Set-Cookie', header);
      return token;
    }
    const requireAuth: RequestHandler = async (req, res, next) => {
      const open = !needsClient(req) && !getBearerTokenFromRequest(req)?.startsWith('oc_client_');
      if (req.method === 'OPTIONS' || open || await authenticateClient(req)) return next();
      deny(req, res);
    };
    const requireSessionAuth: RequestHandler = async (req, res, next) => {
      if (!needsClient(req) || req.method === 'OPTIONS') return next();
      return res.status(401).json({ error: 'UI session authentication required', locked: true });
    };
    return {
      enabled: false, accountLoginStatus, issueAccountSession: async () => false, requireAuth, requireSessionAuth, urlAuthClientOf,
      async resolveAuthContext(req, res, { allowClientAuth = true, allowUrlToken = true } = {}) {
        const existing = cookieOf(req, cookieNameOf(req));
        if (existing && !hasRelayProvenance(req)) return { type: 'session', token: existing };
        const auth = allowClientAuth ? await authenticateClient(req, allowUrlToken) : null;
        if (auth) return clientContext(auth);
        return needsClient(req) ? null : { type: 'session', token: sessionToken(req, res) };
      },
      async handleSessionStatus(req, res) {
        if (!needsClient(req)) return sendSessionStatus(res, 200, { authenticated: true, disabled: true });
        if (await authenticateClient(req)) return sendSessionStatus(res, 200, { authenticated: true, disabled: true, scope: 'client' });
        if (!answerPendingAccountAccess(req, res)) sendSessionStatus(res, 401, { authenticated: false, locked: true, clientAuthRequired: true });
      },
      async handleUrlAuthToken(req, res) {
        const scope = scopeOf(req);
        if (scope === undefined) return res.status(400).json({ error: 'Unknown URL token scope' });
        const auth = await authenticateBearer(req);
        if (auth) return issueUrlToken(res, clientContext(auth).token, scope, auth);
        if (needsClient(req)) return void deny(req, res);
        return issueUrlToken(res, sessionToken(req, res), scope);
      },
      handleSessionCreate: refuse, handlePasskeyRegistrationOptions: refuse, handlePasskeyRegistrationVerify: refuse,
      handlePasskeyAuthenticationOptions: refuse, handlePasskeyAuthenticationVerify: refuse, handlePasskeyRevoke: refuse, handleResetAuth: refuse,
      handlePasskeyStatus(_req, res) { res.json({ enabled: false, hasPasskeys: false, passkeyCount: 0, rpID: null }); },
      handlePasskeyList(_req, res) { res.json({ passkeys: [] }); },
      async ensureSessionToken(req, res) {
        const auth = await authenticateClient(req);
        if (auth) return clientContext(auth).token;
        return needsClient(req) ? null : sessionToken(req, res);
      },
      socketCredentialOf: async req => await clientCredential(req) ?? (needsClient(req) ? null : { clientId: null }),
      dispose() { stopRevocations?.(); },
    };
  }
  const salt = randomBytes(16);
  let expectedHash: Buffer | undefined;
  let secret = readSecret();
  const createPasskeys = () => createUiPasskeys({
    passwordBinding: createHmac('sha256', secret).update(expected).digest('hex'), readSettingsFromDiskMigrated,
  });
  let passkeys = createPasskeys();
  startRateLimitCleanup();
  function verifyPassword(value: API.UiAuthOptions['password']) {
    const candidate = normalize(value);
    if (!candidate) return false;
    try { return timingSafeEqual(hash(candidate, salt), expectedHash ??= hash(expected, salt)); } catch { return false; }
  }
  const tokenOf = (req: AuthRequest) => hasRelayProvenance(req) ? null : cookieOf(req, cookieNameOf(req)) || null;
  async function verifySession(token: string | null) {
    const invalid = { valid: false as const, browserRemoved: false };
    if (!token) return invalid;
    try {
      const { payload } = await (await loadJose()).jwtVerify(token, secret);
      return payload.accountId === undefined ? { valid: true as const, account: null } : await checkAccountClaims(payload, accountLogin);
    } catch { return invalid; }
  }
  async function sessionOf(req: AuthRequest) {
    const token = tokenOf(req);
    const session = await verifySession(token);
    if (!session.valid) {
      if (session.browserRemoved) markBrowserRemoved(req);
      return null;
    }
    if (session.account) rememberRequestAccount(req, session.account);
    return token;
  }
  function clearCookie(req: Request, res: Response, reported = false) {
    res.setHeader('Set-Cookie', [cookie(req, '', 0), ...endedSessionCookies(req, isSecure(req), reported)]);
  }
  async function issueSession(req: Request, res: Response, ttlMs: number, account: SessionAccount | null) {
    const { SignJWT } = await loadJose();
    const claims = account ? sessionClaimsOf(account) : { type: 'ui-session' };
    const token = await new SignJWT(claims).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime(`${ttlMs / 1000}s`).sign(secret);
    res.setHeader('Set-Cookie', cookie(req, token, ttlMs));
  }
  async function signIn(req: Request, res: Response, method: 'password' | 'passkey') {
    const body = bodyOf(req);
    const ttlMs = body?.trustDevice === true ? trustedSessionTtlMs : sessionTtlMs;
    await issueSession(req, res, ttlMs, null);
    const answer = await answerSession(body, ttlMs, method);
    res.setHeader('Cache-Control', 'no-store');
    res.json(answer);
  }
  function unauthorized(req: Request, res: Response) {
    res.status(401);
    if (req.headers.accept?.includes('application/json') || req.path?.startsWith('/api')) res.json({ error: 'UI authentication required', locked: true });
    else res.type('text/plain').send('Authentication required');
  }
  function lock(req: Request, res: Response) {
    clearCookie(req, res);
    if (!answerPendingAccountAccess(req, res)) unauthorized(req, res);
  }
  function passkeyError<T>(res: Response, cause: T) {
    const error = hasProperties(cause) ? cause : undefined;
    res.status(isNumber(error?.statusCode) ? error.statusCode : 400).json({ error: error?.message || 'Passkey request failed' });
  }
  const passkeyRoute = <T>(run: (req: Request, res: Response) => T) => (req: Request, res: Response) => {
    try { res.json(run(req, res)); } catch (error) { passkeyError(res, error); }
  };
  const passkeyCall = <T>(run: (req: Request, res: Response) => Promise<T>) => async (req: Request, res: Response) => {
    try {
      const result = await run(req, res);
      if (!res.headersSent) res.json(result);
    } catch (error) { passkeyError(res, error); }
  };
  async function authenticated(req: AuthRequest, allowUrlToken = true) {
    const token = await sessionOf(req);
    if (token) return token;
    const auth = await authenticateClient(req, allowUrlToken);
    return auth && clientContext(auth).token;
  }
  return {
    enabled: true, accountLoginStatus, urlAuthClientOf,
    async issueAccountSession(req, res, account) {
      await issueSession(req, res, sessionTtlMs, account);
      return true;
    },
    async requireAuth(req, res, next) {
      if (req.method === 'OPTIONS' || await authenticated(req)) return next();
      lock(req, res);
    },
    async requireSessionAuth(req, res, next) {
      if (req.method === 'OPTIONS' || await sessionOf(req)) return next();
      clearCookie(req, res);
      unauthorized(req, res);
    },
    async resolveAuthContext(req, _res, { allowClientAuth = true, allowUrlToken = true }: Access = {}) {
      const token = await sessionOf(req);
      if (token) return { type: 'session', token };
      const auth = allowClientAuth ? await authenticateClient(req, allowUrlToken) : null;
      return auth && clientContext(auth);
    },
    async handleSessionStatus(req, res) {
      const bearer = req.headers?.authorization?.toLowerCase().startsWith('bearer ');
      if (bearer) {
        if (await authenticateBearer(req)) return sendSessionStatus(res, 200, { authenticated: true, scope: 'client' });
        if (!answerPendingAccountAccess(req, res)) sendSessionStatus(res, 401, { authenticated: false, locked: true });
        return;
      }
      if (await sessionOf(req)) return sendSessionStatus(res, 200, { authenticated: true });
      if (await authenticateClient(req)) return sendSessionStatus(res, 200, { authenticated: true, scope: 'client' });
      clearCookie(req, res, true);
      if (answerPendingAccountAccess(req, res)) return;
      sendSessionStatus(res, 401, { authenticated: false, locked: true, accountLogin: lockedAccountLogin(accountLoginStatus(), req) });
    },
    async handleSessionCreate(req, res) {
      if (!await admitLoginAttempt(req, res)) return;
      if (!verifyPassword(bodyOf(req)?.password)) {
        await recordFailedAttempt(req);
        clearCookie(req, res);
        res.status(401).json({ error: 'Invalid credentials' });
        return;
      }
      await clearRateLimit(req);
      await signIn(req, res, 'password');
    },
    async handleUrlAuthToken(req, res) {
      const scope = scopeOf(req);
      if (scope === undefined) return res.status(400).json({ error: 'Unknown URL token scope' });
      const session = await sessionOf(req);
      const auth = session ? null : await authenticateBearer(req);
      const token = auth ? clientContext(auth).token : session;
      if (!token) return void lock(req, res);
      return issueUrlToken(res, token, scope, { ...auth, account: requestAccountOf(req) });
    },
    handlePasskeyStatus: passkeyRoute(req => passkeys.getStatus(req)),
    handlePasskeyList: passkeyRoute(req => ({ passkeys: passkeys.listPasskeys(req) })),
    handlePasskeyRevoke: passkeyRoute(req => passkeys.revokePasskey(req, req.params?.id)),
    handlePasskeyRename: passkeyRoute(req => passkeys.renamePasskey(req, req.params?.id, bodyOf(req)?.label)),
    handlePasskeyRegistrationOptions: passkeyCall(req => {
      const label = bodyOf(req)?.label;
      return passkeys.beginRegistration(req, { label: isString(label) ? label : '' });
    }),
    handlePasskeyRegistrationVerify: passkeyCall(async (req, res) => {
      const session = await verifySession(tokenOf(req));
      if (!session.valid || !session.account) return passkeys.finishRegistration(req.body, null);
      res.status(403).json({ error: 'A passkey is a local way in; add it after signing in with the password' });
    }),
    handlePasskeyAuthenticationOptions: passkeyCall(req => passkeys.beginAuthentication(req)),
    async handlePasskeyAuthenticationVerify(req, res) {
      if (!await admitLoginAttempt(req, res)) return;
      let account;
      try { account = (await passkeys.finishAuthentication(req.body)).account; } catch (error) {
        await recordFailedAttempt(req);
        return passkeyError(res, error);
      }
      await clearRateLimit(req);
      if (account) {
        res.status(403).json({ error: 'This passkey was added through an OpenChamber account; sign in with the account instead' });
        return;
      }
      try { await signIn(req, res, 'passkey'); } catch (error) { passkeyError(res, error); }
    },
    handleResetAuth: passkeyRoute((req, res) => {
      const { clearedCount } = passkeys.clearAllPasskeys();
      if (process.env.OPENCODE_JWT_SECRET) {
        throw Object.assign(new Error('Global sign-out is unavailable while OPENCODE_JWT_SECRET is set'), { statusCode: 400 });
      }
      secret = writeSecret();
      urlTokens.clear();
      passkeys.dispose();
      passkeys = createPasskeys();
      clearCookie(req, res);
      return { cleared: true, clearedPasskeys: clearedCount, signedOutEverywhere: true };
    }),
    async ensureSessionToken(req) {
      const url = await authenticateUrl(req);
      return url ? clientContext(url).token : authenticated(req);
    },
    socketCredentialOf: req => clientCredential(req, async () => await sessionOf(req) !== null),
    dispose() {
      stopRevocations?.();
      disposeLoginRateLimit();
      passkeys.dispose();
    },
  };
};
