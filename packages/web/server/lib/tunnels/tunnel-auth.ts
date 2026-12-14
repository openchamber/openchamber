import crypto from 'crypto';
import type { NextFunction, Request, Response } from '../shared/http-contracts.js';
import type { BearerRequest, RemoteClient } from '../client-auth/contracts.js';
import { HUB_CLIENT_KIND } from '../client-auth/hub-clients.js';
import { rateLimitKey } from '../security/client-address.js';
import { rememberRequestAccount, type RequestAccount } from '../client-auth/client-connections.js';
import { resolveBasePath } from '../shared/base-path.js';

type ScopeRequest = Pick<Request, 'headers' | 'socket' | 'connection'> & Partial<Pick<Request, 'hostname'>>;

interface BootstrapRecord {
  id: string;
  tunnelId: string;
  tokenHash: string;
  issuedAt: number;
  expiresAt: number | null;
  usedAt: number | null;
  revokedAt: number | null;
  account: RequestAccount | null;
}

export interface TunnelSession {
  sessionId: string;
  tunnelId: string;
  mode: string | null;
  publicUrl: string | null;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
  revokedAt: number | null;
  revokedReason: string | null;
  expiredAt: number | null;
  isAuthorized: (() => boolean) | null;
  account: RequestAccount | null;
}

interface ConnectRateLimitRecord {
  count: number;
  lastAttempt: number;
  lockedUntil: number | null;
}

export interface TunnelSessionSummary extends Omit<TunnelSession, 'revokedReason' | 'expiredAt' | 'isAuthorized' | 'account'> {
  status: 'active' | 'inactive';
  inactiveReason: string | null;
}

export type BootstrapExchangeResult =
  | { ok: true; sessionExpiresAt: number }
  | { ok: false; reason: 'rate-limited'; retryAfter: number }
  | { ok: false; reason: 'inactive' | 'missing-token' | 'expired' | 'tunnel-mismatch' | 'invalid-token' };

const isText = (value: unknown): value is string => typeof value === 'string';

const BOOTSTRAP_TOKEN_COOKIE_SAFE_BYTES = 32;
const TUNNEL_SESSION_COOKIE_NAME = 'oc_tunnel_session';
const MAX_TIMER_DELAY_MS = 2_147_483_647;

const CONNECT_RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const CONNECT_RATE_LIMIT_LOCK_MS = 10 * 60 * 1000;
const CONNECT_RATE_LIMIT_MAX_ATTEMPTS = 20;
const CONNECT_RATE_LIMIT_NO_IP_MAX_ATTEMPTS = 5;

const parseCookies = (cookieHeader: Request['headers']['cookie']) => {
  const cookies = new Map<string, string>();
  if (cookieHeader && isText(cookieHeader)) {
    for (const segment of cookieHeader.split(';')) {
      const [name, ...rest] = segment.split('=');
      const key = name?.trim();
      if (!key || cookies.has(key)) continue;
      cookies.set(key, decodeURIComponent(rest.join('=').trim() || ''));
    }
  }
  return Object.fromEntries(cookies);
};

const isSecureRequest = (req: Request) => {
  if (req.secure) {
    return true;
  }
  const forwardedProto = req.headers['x-forwarded-proto'];
  if (isText(forwardedProto)) {
    const firstProto = forwardedProto.split(',')[0]?.trim().toLowerCase();
    return firstProto === 'https';
  }
  return false;
};

const buildCookie = ({ name, value, maxAge, secure, path = resolveBasePath(process.env) || '/' }: {
  name: string;
  value: string;
  maxAge: number;
  secure: boolean;
  path?: string;
}) => {
  const attributes = [
    `${name}=${value}`,
    `Path=${path}`,
    'HttpOnly',
    'SameSite=Lax',
  ];

  attributes.push(`Max-Age=${Math.max(0, Math.floor(maxAge))}`);

  const expires = maxAge === 0
    ? 'Thu, 01 Jan 1970 00:00:00 GMT'
    : new Date(Date.now() + maxAge * 1000).toUTCString();

  attributes.push(`Expires=${expires}`);

  if (secure) {
    attributes.push('Secure');
  }

  return attributes.join('; ');
};

const nowTs = () => Date.now();

const hashToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

const normalizeHost = (candidate: string | null | undefined) => {
  if (!isText(candidate)) {
    return null;
  }
  const trimmed = candidate.trim().toLowerCase();
  if (!trimmed) {
    return null;
  }
  return trimmed.replace(/:\d+$/, '');
};

const normalizeIpCandidate = (candidate: string | null | undefined) => {
  if (!isText(candidate)) {
    return null;
  }

  const trimmed = candidate.trim().toLowerCase();
  if (!trimmed) {
    return null;
  }

  const withoutBrackets = trimmed.startsWith('[') && trimmed.endsWith(']')
    ? trimmed.slice(1, -1)
    : trimmed;

  const withoutZone = withoutBrackets.split('%')[0];
  if (!withoutZone) {
    return null;
  }

  if (withoutZone.startsWith('::ffff:')) {
    const mappedIpv4 = withoutZone.slice('::ffff:'.length);
    if (/^\d+\.\d+\.\d+\.\d+$/.test(mappedIpv4)) {
      return mappedIpv4;
    }
  }

  return withoutZone;
};

const getSocketRemoteIp = (req: ScopeRequest) => {
  const remoteAddress = req?.socket?.remoteAddress || req?.connection?.remoteAddress;
  return normalizeIpCandidate(remoteAddress);
};

const isPrivateOrLoopbackIpv4 = (candidate: string) => {
  const octets = candidate.split('.').map((part) => Number(part));
  if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return false;
  }

  const [first, second] = octets;
  if (first === 127) {
    return true;
  }
  if (first === 10) {
    return true;
  }
  if (first === 172 && second !== undefined && second >= 16 && second <= 31) {
    return true;
  }
  if (first === 192 && second === 168) {
    return true;
  }
  if (first === 169 && second === 254) {
    return true;
  }
  return false;
};

const isPrivateOrLoopbackIpv6 = (candidate: string) => {
  if (candidate === '::1') {
    return true;
  }

  if (candidate.startsWith('fc') || candidate.startsWith('fd')) {
    return true;
  }

  return candidate.startsWith('fe8')
    || candidate.startsWith('fe9')
    || candidate.startsWith('fea')
    || candidate.startsWith('feb');
};

const isPrivateOrLoopbackIp = (candidate: string | null | undefined) => {
  const normalized = normalizeIpCandidate(candidate);
  if (!normalized) {
    return false;
  }

  if (normalized.includes(':')) {
    return isPrivateOrLoopbackIpv6(normalized);
  }

  return isPrivateOrLoopbackIpv4(normalized);
};

const isLocalHost = (host: string | null, req: ScopeRequest) => {
  if (!host) {
    return false;
  }

  const isLocalHostname = host === 'localhost'
    || host === 'host.docker.internal'
    || isPrivateOrLoopbackIp(host);
  return isLocalHostname && isPrivateOrLoopbackIp(getSocketRemoteIp(req));
};

const isLoopbackIp = (candidate: string) => {
  const normalized = normalizeIpCandidate(candidate);
  return normalized === '::1' || Boolean(normalized?.startsWith('127.'));
};

const isForwardedForRemoteClient = (req: ScopeRequest) => {
  const header = req?.headers?.['x-forwarded-for'];
  const value = Array.isArray(header) ? header.join(',') : header;
  if (!value) {
    return false;
  }
  return value.split(',').some((entry) => entry.trim() && !isLoopbackIp(entry));
};

const getRateLimitKey = (req: Request) => rateLimitKey(req, 'connect-rate-limit:no-ip');

export type HubBearerCheck = (token: string, req: BearerRequest) => Promise<string | null>;

export const hubBearerCheck = (authenticate: (token: string, req: BearerRequest) => Promise<{ client?: RemoteClient } | null>): HubBearerCheck => async (token, req) => {
  const client = (await authenticate(token, req))?.client;
  return client?.clientKind === HUB_CLIENT_KIND ? client.id : null;
};

export type SubscribeClientRevoked = (listener: (clientId: string) => void) => () => void;

const HUB_BEARER = /^Bearer\s+(oc_client_\S+)$/i;

const clientBearerOf = (req: BearerRequest) => {
  const header = req.headers?.authorization;
  return isText(header) ? HUB_BEARER.exec(header.trim())?.[1] ?? null : null;
};

const rateLimitMaxForKey = (key: string) => {
  if (key === 'connect-rate-limit:no-ip') {
    return CONNECT_RATE_LIMIT_NO_IP_MAX_ATTEMPTS;
  }
  return CONNECT_RATE_LIMIT_MAX_ATTEMPTS;
};

export const createTunnelAuth = ({ authenticateHubBearer, subscribeClientRevoked }: { authenticateHubBearer?: HubBearerCheck; subscribeClientRevoked?: SubscribeClientRevoked } = {}) => {
  let activeTunnelId: string | null = null;
  let activeTunnelHost: string | null = null;
  let activeTunnelOrigin: string | null = null;
  let activeTunnelMode: string | null = null;
  let activeTunnelPublicUrl: string | null = null;
  let bootstrapRecord: BootstrapRecord | null = null;
  let accountAuthorizer: (account: RequestAccount) => boolean = () => false;

  const tunnelSessions = new Map<string, TunnelSession>();
  const activeSessionBindings = new Set<() => void>();
  const connectRateLimiter = new Map<string, ConnectRateLimitRecord>();

  const clearTunnelSessionCookie = (req: Request, res: Response) => {
    const secure = isSecureRequest(req);
    const headers = [buildCookie({
      name: TUNNEL_SESSION_COOKIE_NAME,
      value: '',
      maxAge: 0,
      secure,
    })];
    if (resolveBasePath(process.env)) {
      headers.push(buildCookie({
        name: TUNNEL_SESSION_COOKIE_NAME,
        value: '',
        maxAge: 0,
        secure,
        path: '/',
      }));
    }
    res.setHeader('Set-Cookie', headers);
  };

  const setTunnelSessionCookie = (req: Request, res: Response, sessionId: string, ttlMs: number) => {
    const secure = isSecureRequest(req);
    const maxAge = Math.max(0, Math.floor(ttlMs / 1000));
    const header = buildCookie({
      name: TUNNEL_SESSION_COOKIE_NAME,
      value: encodeURIComponent(sessionId),
      maxAge,
      secure,
    });
    res.setHeader('Set-Cookie', header);
  };

  const classifyRequestScope = (req: ScopeRequest) => {
    if (!activeTunnelId) return 'local';
    const hostHeader = normalizeHost(isText(req.headers.host) ? req.headers.host : '');
    const reqHost = normalizeHost(isText(req.hostname) ? req.hostname : '') || hostHeader;

    if (activeTunnelHost && reqHost === activeTunnelHost) {
      return 'tunnel';
    }

    const forwardedHost = req.headers['x-forwarded-host'];
    const rawPublicForward = req.hostname === undefined && isText(forwardedHost)
      && !isLocalHost(normalizeHost(forwardedHost.split(',')[0]), req);
    if (isLocalHost(reqHost, req) && !isForwardedForRemoteClient(req) && !rawPublicForward) {
      return 'local';
    }

    return 'unknown-public';
  };

  const revokeBootstrapToken = () => {
    if (!bootstrapRecord) {
      return 0;
    }
    if (bootstrapRecord.revokedAt) {
      return 0;
    }
    if (!bootstrapRecord.revokedAt) {
      bootstrapRecord.revokedAt = nowTs();
    }
    return 1;
  };

  const releaseActiveBindings = () => {
    for (const invalidate of activeSessionBindings) invalidate();
    activeSessionBindings.clear();
  };

  const invalidateTunnelSessions = (tunnelId: string, reason = 'tunnel-stopped') => {
    const revokedAt = nowTs();
    let count = 0;
    for (const record of tunnelSessions.values()) {
      if (record.tunnelId === tunnelId && !record.revokedAt) {
        record.revokedAt = revokedAt;
        record.revokedReason = reason;
        count += 1;
      }
    }
    if (tunnelId === activeTunnelId) releaseActiveBindings();
    return count;
  };

  const revokeTunnelArtifacts = (tunnelId: string) => {
    const revokedBootstrapCount = bootstrapRecord && bootstrapRecord.tunnelId === tunnelId
      ? revokeBootstrapToken()
      : 0;
    const invalidatedSessionCount = invalidateTunnelSessions(tunnelId, 'tunnel-revoked');
    return { revokedBootstrapCount, invalidatedSessionCount };
  };

  const setActiveTunnel = ({ tunnelId, publicUrl, mode = null }: {
    tunnelId: string;
    publicUrl: string;
    mode?: string | null;
  }) => {
    if (activeTunnelId !== tunnelId) releaseActiveBindings();
    activeTunnelId = tunnelId;
    activeTunnelMode = mode;
    activeTunnelPublicUrl = publicUrl || null;
    try {
      const url = new URL(publicUrl);
      activeTunnelHost = normalizeHost(url.host);
      activeTunnelOrigin = url.origin;
    } catch {
      activeTunnelHost = null;
      activeTunnelOrigin = null;
    }
  };

  const clearActiveTunnel = () => {
    if (activeTunnelId) {
      revokeTunnelArtifacts(activeTunnelId);
    }
    activeTunnelId = null;
    activeTunnelHost = null;
    activeTunnelOrigin = null;
    activeTunnelMode = null;
    activeTunnelPublicUrl = null;
    bootstrapRecord = null;
  };

  const isBootstrapRecordUsable = (record: BootstrapRecord | null): record is BootstrapRecord => {
    if (!record || record.revokedAt || record.usedAt) {
      return false;
    }
    if (record.expiresAt !== null && nowTs() >= record.expiresAt) {
      return false;
    }
    return true;
  };

  const issueBootstrapToken = ({ ttlMs, account = null }: { ttlMs: number | null; account?: RequestAccount | null }) => {
    if (!activeTunnelId) {
      throw new Error('Tunnel is not active');
    }

    revokeBootstrapToken();

    const token = crypto.randomBytes(BOOTSTRAP_TOKEN_COOKIE_SAFE_BYTES).toString('base64url');
    const issuedAt = nowTs();
    const expiresAt = Number.isFinite(ttlMs) && ttlMs !== null && ttlMs > 0 ? issuedAt + ttlMs : null;

    bootstrapRecord = {
      id: crypto.randomUUID(),
      tunnelId: activeTunnelId,
      tokenHash: hashToken(token),
      issuedAt,
      expiresAt,
      usedAt: null,
      revokedAt: null,
      account,
    };

    return {
      token,
      expiresAt,
    };
  };

  const getBootstrapStatus = () => {
    if (!isBootstrapRecordUsable(bootstrapRecord)) {
      return {
        hasBootstrapToken: false,
        bootstrapExpiresAt: null,
      };
    }

    return {
      hasBootstrapToken: true,
      bootstrapExpiresAt: bootstrapRecord.expiresAt,
    };
  };

  const checkConnectRateLimit = (req: Request) => {
    const key = getRateLimitKey(req);
    const now = nowTs();
    const maxAttempts = rateLimitMaxForKey(key);
    const record = connectRateLimiter.get(key);

    if (record?.lockedUntil && now < record.lockedUntil) {
      return {
        allowed: false,
        retryAfter: Math.ceil((record.lockedUntil - now) / 1000),
      };
    }

    if (!record || now - record.lastAttempt > CONNECT_RATE_LIMIT_WINDOW_MS) {
      return { allowed: true, retryAfter: 0 };
    }

    if (record.count >= maxAttempts) {
      const lockedUntil = now + CONNECT_RATE_LIMIT_LOCK_MS;
      connectRateLimiter.set(key, {
        count: record.count + 1,
        lastAttempt: now,
        lockedUntil,
      });
      return {
        allowed: false,
        retryAfter: Math.ceil(CONNECT_RATE_LIMIT_LOCK_MS / 1000),
      };
    }

    return { allowed: true, retryAfter: 0 };
  };

  const recordConnectFailedAttempt = (req: Request) => {
    const key = getRateLimitKey(req);
    const now = nowTs();
    const record = connectRateLimiter.get(key);

    if (!record || now - record.lastAttempt > CONNECT_RATE_LIMIT_WINDOW_MS) {
      connectRateLimiter.set(key, { count: 1, lastAttempt: now, lockedUntil: null });
      return;
    }

    connectRateLimiter.set(key, {
      count: record.count + 1,
      lastAttempt: now,
      lockedUntil: record.lockedUntil || null,
    });
  };

  const clearConnectRateLimit = (req: Request) => {
    const key = getRateLimitKey(req);
    connectRateLimiter.delete(key);
  };

  const getTunnelSessionFromRequest = (req: Pick<Request, 'headers'>) => {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[TUNNEL_SESSION_COOKIE_NAME];
    if (!token) {
      return null;
    }
    const session = tunnelSessions.get(token);
    if (!session) {
      return null;
    }
    if (session.revokedAt) {
      return null;
    }
    if (session.expiresAt <= nowTs()) {
      if (!session.expiredAt) {
        session.expiredAt = nowTs();
      }
      return null;
    }
    if (session.tunnelId !== activeTunnelId) {
      return null;
    }
    if (session.isAuthorized && !session.isAuthorized()) {
      return null;
    }
    session.lastSeenAt = nowTs();
    if (session.account) rememberRequestAccount(req, session.account);
    return session;
  };

  const bindTunnelSession = (req: Pick<Request, 'headers'>, invalidate: () => void) => {
    const session = getTunnelSessionFromRequest(req);
    if (!session) return null;
    let timer: ReturnType<typeof setTimeout>;
    const scheduleExpiry = () => {
      const remaining = session.expiresAt - nowTs();
      if (remaining <= 0) { invalidate(); return; }
      timer = setTimeout(scheduleExpiry, Math.min(remaining, MAX_TIMER_DELAY_MS));
      timer.unref();
    };
    activeSessionBindings.add(invalidate);
    scheduleExpiry();
    return () => {
      clearTimeout(timer);
      activeSessionBindings.delete(invalidate);
    };
  };

  const hubClientOf = async (req: BearerRequest) => {
    const token = clientBearerOf(req);
    if (!token || !authenticateHubBearer) return null;
    try {
      return await authenticateHubBearer(token, req);
    } catch {
      return null;
    }
  };

  const hasHubBearer = async (req: BearerRequest) => (await hubClientOf(req)) !== null;

  const hubClientBindings = new Map<string, Set<() => void>>();
  let unsubscribeRevoked: (() => void) | null = null;

  const bindHubClient = (clientId: string, invalidate: () => void) => {
    unsubscribeRevoked ??= subscribeClientRevoked?.((revokedId) => {
      const bound = hubClientBindings.get(revokedId);
      hubClientBindings.delete(revokedId);
      for (const close of bound ?? []) close();
    }) ?? null;
    const bound = hubClientBindings.get(clientId) ?? new Set<() => void>();
    bound.add(invalidate);
    hubClientBindings.set(clientId, bound);
    return () => {
      bound.delete(invalidate);
      if (bound.size === 0 && hubClientBindings.get(clientId) === bound) hubClientBindings.delete(clientId);
    };
  };

  const requireTunnelSession = async (req: Request, res: Response, next: NextFunction) => {
    if (getTunnelSessionFromRequest(req) || await hasHubBearer(req)) {
      return next();
    }

    clearTunnelSessionCookie(req, res);
    res.status(401).json({
      error: 'Tunnel authentication required',
      locked: true,
      tunnelLocked: true,
    });
  };

  const exchangeBootstrapToken = ({ req, res, token, sessionTtlMs }: {
    req: Request;
    res: Response;
    token: unknown;
    sessionTtlMs: number;
  }): BootstrapExchangeResult => {
    const rateLimit = checkConnectRateLimit(req);
    if (!rateLimit.allowed) {
      return {
        ok: false,
        reason: 'rate-limited',
        retryAfter: rateLimit.retryAfter,
      };
    }

    if (!activeTunnelId || !bootstrapRecord) {
      recordConnectFailedAttempt(req);
      return { ok: false, reason: 'inactive' };
    }

    if (!token || !isText(token)) {
      recordConnectFailedAttempt(req);
      return { ok: false, reason: 'missing-token' };
    }

    if (!isBootstrapRecordUsable(bootstrapRecord)) {
      recordConnectFailedAttempt(req);
      return { ok: false, reason: 'expired' };
    }

    if (bootstrapRecord.tunnelId !== activeTunnelId) {
      recordConnectFailedAttempt(req);
      return { ok: false, reason: 'tunnel-mismatch' };
    }

    const incomingHash = hashToken(token);
    const expected = bootstrapRecord.tokenHash;
    const validHash = incomingHash.length === expected.length
      && crypto.timingSafeEqual(Buffer.from(incomingHash), Buffer.from(expected));

    if (!validHash) {
      recordConnectFailedAttempt(req);
      return { ok: false, reason: 'invalid-token' };
    }

    const { account } = bootstrapRecord;
    if (account && !accountAuthorizer(account)) {
      recordConnectFailedAttempt(req);
      return { ok: false, reason: 'expired' };
    }

    bootstrapRecord.usedAt = nowTs();
    clearConnectRateLimit(req);

    return {
      ok: true,
      sessionExpiresAt: startTunnelSession(req, res, activeTunnelId, sessionTtlMs, account ? () => accountAuthorizer(account) : null, account),
    };
  };

  const startTunnelSession = (req: Request, res: Response, tunnelId: string, sessionTtlMs: number, isAuthorized: (() => boolean) | null, account: RequestAccount | null) => {
    const sessionId = crypto.randomBytes(32).toString('base64url');
    const createdAt = nowTs();
    const expiresAt = createdAt + sessionTtlMs;
    tunnelSessions.set(sessionId, {
      sessionId,
      tunnelId,
      mode: activeTunnelMode,
      publicUrl: activeTunnelPublicUrl,
      createdAt,
      lastSeenAt: createdAt,
      expiresAt,
      revokedAt: null,
      revokedReason: null,
      expiredAt: null,
      isAuthorized,
      account,
    });
    setTunnelSessionCookie(req, res, sessionId, sessionTtlMs);
    return expiresAt;
  };

  const issueAuthorizedSession = ({ req, res, sessionTtlMs, isAuthorized, account }: {
    req: Request;
    res: Response;
    sessionTtlMs: number;
    isAuthorized: () => boolean;
    account: RequestAccount;
  }) => {
    if (!activeTunnelId) return false;
    startTunnelSession(req, res, activeTunnelId, sessionTtlMs, isAuthorized, account);
    return true;
  };

  const listTunnelSessions = () => {
    const now = nowTs();

    const sessions: TunnelSessionSummary[] = [];
    for (const record of tunnelSessions.values()) {
      const isExpired = record.expiresAt <= now;
      if (isExpired && !record.expiredAt) {
        record.expiredAt = now;
      }

      const active = !record.revokedAt && !isExpired && record.tunnelId === activeTunnelId;
      const status = active ? 'active' : 'inactive';
      const inactiveReason = record.revokedAt ? (record.revokedReason || 'revoked') : (isExpired ? 'expired' : 'inactive');

      sessions.push({
        sessionId: record.sessionId,
        tunnelId: record.tunnelId,
        mode: record.mode,
        publicUrl: record.publicUrl,
        createdAt: record.createdAt,
        lastSeenAt: record.lastSeenAt,
        expiresAt: record.expiresAt,
        revokedAt: record.revokedAt,
        status,
        inactiveReason: status === 'inactive' ? inactiveReason : null,
      });
    }

    sessions.sort((a, b) => b.createdAt - a.createdAt);
    return sessions;
  };

  return {
    classifyRequestScope,
    setActiveTunnel,
    clearActiveTunnel,
    revokeTunnelArtifacts,
    issueBootstrapToken,
    setAccountAuthorizer: (authorize: (account: RequestAccount) => boolean) => { accountAuthorizer = authorize; },
    getBootstrapStatus,
    requireTunnelSession,
    getTunnelSessionFromRequest,
    hasHubBearer,
    hubClientOf,
    bindHubClient,
    bindTunnelSession,
    exchangeBootstrapToken,
    issueAuthorizedSession,
    listTunnelSessions,
    clearTunnelSessionCookie,
    getActiveTunnelId: () => activeTunnelId,
    getActiveTunnelHost: () => activeTunnelHost,
    getActiveTunnelOrigin: () => activeTunnelOrigin,
    getActiveTunnelMode: () => activeTunnelMode,
  };
};
