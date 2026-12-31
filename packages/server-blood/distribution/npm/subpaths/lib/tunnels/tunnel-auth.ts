import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { BlockList } from 'node:net';
import { binding } from '../../native.js';
import { isString } from '../shared/guards.js';
import { rateLimitKey } from '../security/client-address.js';
import { HUB_CLIENT_KIND } from '../client-auth/hub-clients.js';
import { rememberRequestAccount } from '../client-auth/client-connections.js';
import type { RequestAccount } from '../../../contracts/lib/client-auth/client-connections.js';
import type { Request, Response } from '../shared/http-contracts.js';
import type { createTunnelAuth as Create, hubBearerCheck as Check, TunnelSession, BootstrapExchangeResult } from '../../../contracts/lib/tunnels/tunnel-auth.js';
export type * from '../../../contracts/lib/tunnels/tunnel-auth.js';

type Auth = ReturnType<typeof Create>;
type Bootstrap = Pick<TunnelSession, 'account' | 'tunnelId' | 'revokedAt'> & {
  expiresAt: number | null; usedAt: number | null; digest: Buffer;
};
type Attempts = Map<string, { count: number; at: number; until: number }>;
type Denial = Extract<BootstrapExchangeResult, { ok: false; retryAfter?: never }>['reason'];
const scope = binding<(active: string | null, host: string | null, local: boolean, forwarded: boolean, external: boolean) =>
  ReturnType<Auth['classifyRequestScope']>>('account.tunnelScope');
const usable = binding<(record: Bootstrap | null) => boolean>('account.tunnelUsable');
const read = binding<(record: TunnelSession | undefined, id: string | null) => TunnelSession | null>('account.tunnelRead');
const summaries = binding<(rows: TunnelSession[], id: string | null) => ReturnType<Auth['listTunnelSessions']>>('account.tunnelSessions');
const revoke = binding<(rows: TunnelSession[], id: string) => number>('account.tunnelRevoke');
const digest = (token: string) => createHash('sha256').update(token).digest();
const matches = (token: string, expected: Buffer) => timingSafeEqual(digest(token), expected);
const exchange = binding<(attempts: Attempts, key: string, id: string | null, record: Bootstrap | null, token: string,
  check: typeof matches, authorize: (account: RequestAccount) => boolean) => Denial | number | null>('account.tunnelExchange');
const networks = new BlockList();
for (const range of ['10.0.0.0/8', '127.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '169.254.0.0/16']) {
  const [addr, bits] = range.split('/');
  networks.addSubnet(addr, Number(bits));
}
const host = (raw?: string) => isString(raw) ? raw.trim().toLowerCase().replace(/:\d+$/, '') || null : null;
function ip(raw?: string | null) {
  return raw?.trim().toLowerCase().replace(/^\[(.*)\]$/, '$1').split('%')[0]?.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, '') ?? '';
}
function privateAddress(value?: string | null) {
  const address = ip(value);
  if (address.includes(':')) return address === '::1' || /^f[cd]|^fe[89ab]/.test(address);
  const bytes = address.split('.').map(Number);
  return bytes.length === 4 && bytes.every(byte => Number.isInteger(byte) && byte >= 0 && byte <= 255) && networks.check(bytes.join('.'));
}
const name = 'oc_tunnel_session';
function cookie(req: Request, res: Response, id = '', ttl = 0) {
  const proto = req.headers['x-forwarded-proto'];
  const secure = req.secure || (isString(proto) && proto.split(',')[0].trim().toLowerCase() === 'https');
  const age = Math.max(0, Math.floor(ttl / 1000));
  const expiry = new Date(age === 0 ? 0 : Date.now() + age * 1000).toUTCString();
  res.setHeader('Set-Cookie', `${name}=${encodeURIComponent(id)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}; Expires=${expiry}${secure ? '; Secure' : ''}`);
}
const random = () => randomBytes(32).toString('base64url');
export const hubBearerCheck: typeof Check = authenticate => async (token, req) => {
  const client = (await authenticate(token, req))?.client;
  return client?.clientKind === HUB_CLIENT_KIND ? client.id : null;
};

export const createTunnelAuth: typeof Create = ({ authenticateHubBearer, subscribeClientRevoked } = {}) => {
  let active: string | null = null;
  let hostname: string | null = null;
  let origin: string | null = null;
  let mode: string | null = null;
  let publicUrl: string | null = null;
  let bootstrap: Bootstrap | null = null;
  let authorize: (account: RequestAccount) => boolean = () => false;
  const attempts: Attempts = new Map();
  const sessions = new Map<string, TunnelSession>();
  const invalidations = new Set<() => void>();
  const clients = new Map<string, Set<() => void>>();
  let unsubscribe: (() => void) | undefined;
  function release() {
    for (const close of invalidations) close();
    invalidations.clear();
  }
  function revokeLink() {
    if (!bootstrap || bootstrap.revokedAt) return 0;
    bootstrap.revokedAt = Date.now();
    return 1;
  }
  function revokeTunnelArtifacts(id: string) {
    const revokedBootstrapCount = bootstrap?.tunnelId === id ? revokeLink() : 0;
    const invalidatedSessionCount = revoke([...sessions.values()], id);
    if (active === id) release();
    return { revokedBootstrapCount, invalidatedSessionCount };
  }
  const getTunnelSessionFromRequest: Auth['getTunnelSessionFromRequest'] = req => {
    const raw = req.headers.cookie;
    if (!isString(raw)) return null;
    let id = '';
    for (const part of raw.split(';')) {
      const [key, ...pieces] = part.split('=');
      if (!key.trim()) continue;
      const value = decodeURIComponent(pieces.join('=').trim());
      if (key.trim() === name) id = value;
    }
    const session = read(sessions.get(id), active);
    if (session?.account) rememberRequestAccount(req, session.account);
    return session;
  };
  const hubClientOf: Auth['hubClientOf'] = async req => {
    const header = req.headers?.authorization;
    const token = isString(header) && /^Bearer\s+(oc_client_\S+)$/i.exec(header.trim())?.[1];
    if (!token || !authenticateHubBearer) return null;
    try { return await authenticateHubBearer(token, req); } catch { return null; }
  };
  const hasHubBearer: Auth['hasHubBearer'] = async req => await hubClientOf(req) !== null;
  function issue(req: Request, res: Response, tunnelId: string, ttl: number, isAuthorized: TunnelSession['isAuthorized'], account: RequestAccount | null) {
    const sessionId = random();
    const createdAt = Date.now();
    const expiresAt = createdAt + ttl;
    sessions.set(sessionId, { sessionId, tunnelId, mode, publicUrl, createdAt, lastSeenAt: createdAt, expiresAt,
      revokedAt: null, revokedReason: null, expiredAt: null, isAuthorized, account });
    cookie(req, res, sessionId, ttl);
    return expiresAt;
  }
  return {
    classifyRequestScope(req) {
      if (!active) return 'local';
      const peer = privateAddress(req.socket?.remoteAddress || req.connection?.remoteAddress);
      const local = (value: string | null) => peer && (value === 'localhost' || value === 'host.docker.internal' || privateAddress(value));
      const target = host(req.hostname) || host(req.headers.host);
      const forwarded = req.headers['x-forwarded-for'];
      const remote = (Array.isArray(forwarded) ? forwarded.join(',') : forwarded || '').split(',')
        .some(value => value.trim() && !/^(?:127\.|::1$)/.test(ip(value)));
      const via = req.headers['x-forwarded-host'];
      return scope(hostname, target, local(target), remote, req.hostname === undefined && isString(via) && !local(host(via.split(',')[0])));
    },
    setActiveTunnel(next) {
      if (next.tunnelId !== active) release();
      active = next.tunnelId;
      mode = next.mode ?? null;
      publicUrl = next.publicUrl || null;
      const url = URL.parse(next.publicUrl);
      hostname = host(url?.host);
      origin = url?.origin ?? null;
    },
    clearActiveTunnel() {
      if (active) revokeTunnelArtifacts(active);
      active = hostname = origin = mode = publicUrl = bootstrap = null;
    },
    revokeTunnelArtifacts,
    issueBootstrapToken({ ttlMs, account = null }) {
      if (!active) throw new Error('Tunnel is not active');
      revokeLink();
      const token = random();
      const expiresAt = ttlMs !== null && Number.isFinite(ttlMs) && ttlMs > 0 ? Date.now() + ttlMs : null;
      bootstrap = { tunnelId: active, digest: digest(token), expiresAt, usedAt: null, revokedAt: null, account };
      return { token, expiresAt };
    },
    setAccountAuthorizer(check) { authorize = check; },
    getBootstrapStatus() {
      const hasBootstrapToken = usable(bootstrap);
      return { hasBootstrapToken, bootstrapExpiresAt: hasBootstrapToken && bootstrap ? bootstrap.expiresAt : null };
    },
    async requireTunnelSession(req, res, next) {
      if (getTunnelSessionFromRequest(req) || await hasHubBearer(req)) return next();
      cookie(req, res);
      res.status(401).json({ error: 'Tunnel authentication required', locked: true, tunnelLocked: true });
    },
    getTunnelSessionFromRequest, hasHubBearer, hubClientOf,
    bindHubClient(id, close) {
      unsubscribe ??= subscribeClientRevoked?.(revoked => {
        const listeners = clients.get(revoked);
        clients.delete(revoked);
        for (const invalidate of listeners ?? []) invalidate();
      });
      const listeners = clients.get(id) ?? new Set<() => void>();
      clients.set(id, listeners);
      listeners.add(close);
      return () => {
        listeners.delete(close);
        if (!listeners.size && clients.get(id) === listeners) clients.delete(id);
      };
    },
    bindTunnelSession(req, invalidate) {
      const row = getTunnelSessionFromRequest(req);
      if (!row) return null;
      let timer: NodeJS.Timeout;
      const schedule = () => {
        const remaining = row.expiresAt - Date.now();
        if (remaining <= 0) return invalidate();
        timer = setTimeout(schedule, Math.min(remaining, 2147483647)).unref();
      };
      invalidations.add(invalidate);
      schedule();
      return () => { clearTimeout(timer); invalidations.delete(invalidate); };
    },
    exchangeBootstrapToken({ req, res, token, sessionTtlMs }) {
      const key = rateLimitKey(req, 'connect-rate-limit:no-ip');
      const reason = exchange(attempts, key, active, bootstrap, isString(token) ? token : '', matches, authorize);
      if (reason === null && active && bootstrap) {
        const { account } = bootstrap;
        return { ok: true, sessionExpiresAt: issue(req, res, active, sessionTtlMs, account ? () => authorize(account) : null, account) };
      }
      if (Number.isFinite(reason)) return { ok: false, reason: 'rate-limited', retryAfter: Math.ceil(Number(reason) / 1000) };
      return { ok: false, reason: isString(reason) ? reason : 'inactive' };
    },
    issueAuthorizedSession({ req, res, sessionTtlMs, isAuthorized, account }) {
      if (!active) return false;
      issue(req, res, active, sessionTtlMs, isAuthorized, account);
      return true;
    },
    listTunnelSessions: () => summaries([...sessions.values()], active).sort((a, b) => b.createdAt - a.createdAt),
    clearTunnelSessionCookie: (req, res) => cookie(req, res),
    getActiveTunnelId: () => active, getActiveTunnelHost: () => hostname, getActiveTunnelOrigin: () => origin, getActiveTunnelMode: () => mode,
  };
};
