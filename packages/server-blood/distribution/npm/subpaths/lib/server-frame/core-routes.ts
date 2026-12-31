import { binding } from '../../native.js';
import { registerAccountGrantRoutes } from '../client-auth/account-grant-routes.js';
import { requestAccountOf } from '../client-auth/client-connections.js';
import { createClientRevoker } from '../client-auth/client-revoker.js';
import { DESKTOP_LOCAL_CLIENT_ID, trustedDesktopLocalClient } from '../client-auth/desktop-local-token.js';
import { resolveClientCreation } from '../client-auth/hub-clients.js';
import { candidateUrlType, isLocalOnlyCandidateSet, isLoopbackCandidateUrl, normalizeCandidateUrl } from '../client-auth/pairing-candidates.js';
import { registerPairingRedemptionRoute } from '../client-auth/pairing-redemption-route.js';
import { refusePairingByPolicy } from '../client-auth/pairing.js';
import { createRedeemRateLimiter } from '../client-auth/redeem-rate-limit.js';
import { collectLocalFileDiagnostics } from '../diagnostics/local-files.js';
import { serverDiagnosticJournal } from '../diagnostics/server-journal.js';
import { buildExternalManualRestartResponse } from '../opencode/config-mutation-response.js';
import { hasProperties, isString } from '../shared/object-guards.js';
import { getBearerTokenFromRequest } from '../ui-auth/bearer-token.js';
import { createSessionStatusHandler } from '../ui-auth/session-status-response.js';
import { createApiAuthGate, isRouteGatedApiRequest } from './api-auth-gate.js';
import { createBrowserSessionAuth } from './browser-session-auth.js';
import { registerHealthRoute } from './health-route.js';
import { serverCompatibility } from './server-compatibility.js';
import { readServerId, readServerIdentity } from './server-identity.js';
import type { AccountGrantRedemptionInput } from '../client-auth/account-grant.js';
import type { ClientInput, PairingInput, RedemptionInput } from '../client-auth/contracts.js';
import type { RelayPairingCandidate } from '../relay/service.js';
import type { NextFunction, Request, RequestHandler, Response } from '../shared/http-contracts.js';
import type { AuthContext } from '../ui-auth/ui-auth.js';
import type * as API from '../../../contracts/lib/server-frame/core-routes.js';
export { registerCommonRequestMiddleware, type CommonRequestDependencies } from './common-request-middleware.js';
export type {
  AuthAndAccessDependencies, DirectPairingCandidate, RequestAuthorizationDependencies, ServerStatusDependencies, SettingsUtilityDependencies,
} from '../../../contracts/lib/server-frame/core-routes.js';

interface Input extends ClientInput, PairingInput, RedemptionInput, AccountGrantRedemptionInput {
  serverUrl?: unknown;
  includeRelay?: unknown;
  includeDirect?: unknown;
  url?: unknown;
}
type Context = Pick<AuthContext, 'type' | 'client' | 'clientId'>;
type Handler = (context: Context) => Promise<void | Response>;
type Candidate = API.DirectPairingCandidate | RelayPairingCandidate;
type Handle = (req: Request, res: Response) => void | Promise<void>;

const fromLoopback = binding<(address: string | undefined, headers: Request['headers']) => boolean>('npmFrame.localPeer');
const loopbackUrl = binding<(url: Input['url']) => URL | null>('npmFrame.loopback');
const originOf = binding<(headers: Request['headers'], encrypted: boolean) => string | null>('npmFrame.origin');
const directCandidates = binding<(preferred: string | null, origin: string | null, kind: typeof candidateUrlType, loopback: typeof isLoopbackCandidateUrl) => API.DirectPairingCandidate[]>('npmFrame.candidates');
const readBody = (req: Request): Input | undefined => hasProperties(req.body) ? req.body : undefined;
const requestOrigin = (req: Request) => originOf(req.headers, 'encrypted' in req.socket && Boolean(req.socket.encrypted));
const requestIp = (req: Request) => req.socket.remoteAddress || 'unknown';
const uncached = (res: Response) => { res.setHeader('Cache-Control', 'no-store'); };
const tunneled = (tunnel: API.RequestAuthorizationDependencies['tunnelAuthController'], req: Request) => {
  const scope = tunnel?.classifyRequestScope?.(req);
  return scope === 'tunnel' || scope === 'unknown-public';
};

export const registerHttpResponseDiagnostics: typeof API.registerHttpResponseDiagnostics = (app, journal = serverDiagnosticJournal) => {
  app.use((req, res, next) => {
    res.once('finish', () => { journal.recordHttpResponse(req.method, req.path, res.statusCode); });
    next();
  });
};

export const isRequestAuthorized: typeof API.isRequestAuthorized = async (req, res, { tunnelAuthController: tunnel, uiAuthController: ui }) => {
  if (tunneled(tunnel, req)) return Boolean(tunnel?.getTunnelSessionFromRequest(req));
  return Boolean(await ui?.resolveAuthContext(req, res, { allowUrlToken: false }));
};

export const registerServerStatusRoutes: typeof API.registerServerStatusRoutes = (app, {
  process, openchamberVersion, runtimeName, serverStartedAt, containerInstanceId, gracefulShutdown, getHealthSnapshot,
  getServerPort = () => null, getTunnelUrl = () => null, getServerId = async () => null,
  tunnelAuthController: tunnel = null, uiAuthController: ui = null, readOpenCodeLoad = null, readConversationRewindSupport,
}) => {
  const resolveServerId = () => readServerId(getServerId);
  const isLocalPeer = (req: Request) => fromLoopback(req.socket?.remoteAddress, req.headers)
    && (!tunnel?.classifyRequestScope || tunnel.classifyRequestScope(req) === 'local');
  registerHealthRoute({ app, getHealthSnapshot, resolveServerId, openchamberVersion, runtimeName, getCompatibility: () => serverCompatibility(getHealthSnapshot()), isLocalPeer });

  const localOnly: RequestHandler = (req, res, next) => {
    if (!isLocalPeer(req)) { res.status(403).json({ error: 'Local diagnostics require a loopback connection' }); return; }
    if (ui?.requireAuth) return ui.requireAuth(req, res, next);
    next();
  };
  app.get('/api/diagnostics/local-files', localOnly, async (_req, res) => {
    try {
      const webPort = getServerPort();
      res.json(await collectLocalFileDiagnostics(webPort === null ? {} : { webPort }));
    } catch { res.status(500).json({ error: 'Diagnostics unavailable' }); }
  });
  app.get('/api/diagnostics/opencode-load', localOnly, async (_req, res) => {
    if (!readOpenCodeLoad) { res.status(404).json({ error: 'Diagnostics unavailable' }); return; }
    try { res.json(await readOpenCodeLoad()); } catch { res.status(500).json({ error: 'Diagnostics unavailable' }); }
  });
  app.get('/api/version', async (_req, res) => {
    const serverId = await resolveServerId();
    res.json({
      status: 'ok', openchamberVersion, runtime: runtimeName, startedAt: serverStartedAt,
      compatibility: await serverCompatibility(getHealthSnapshot(), readConversationRewindSupport), ...(serverId && { serverId }),
    });
  });

  app.post('/api/system/shutdown', async (req, res, next) => {
    const stop = () => {
      res.json({ ok: true });
      gracefulShutdown({ exitProcess: true }).catch(error => { console.error('Shutdown request failed:', error?.message || error); });
    };
    try {
      if (!ui) stop();
      else if (tunneled(tunnel, req) && tunnel?.requireTunnelSession) await tunnel.requireTunnelSession(req, res, stop);
      else await ui.requireAuth(req, res, stop);
    } catch (error) { next(error); }
  });
  app.get('/api/system/info', async (req, res) => {
    const info = { openchamberVersion, runtime: runtimeName, pid: process.pid, startedAt: serverStartedAt, containerInstanceId };
    const authorized = await isRequestAuthorized(req, res, { tunnelAuthController: tunnel, uiAuthController: ui }).catch(() => false);
    res.json(authorized ? { ...info, port: getServerPort(), tunnelUrl: getTunnelUrl() } : info);
  });
};

export const registerAuthAndAccessRoutes: typeof API.registerAuthAndAccessRoutes = (app, {
  express, tunnelAuthController: tunnel, uiAuthController: ui, remoteClientAuthRuntime: remote, clientPairingRuntime: pairing,
  readSettingsFromDiskMigrated, normalizeTunnelSessionTtlMs, getRelayPairingCandidate = async () => null, reconcileRelay = async () => {},
  removeClientPushDevices = async () => {}, getPairingTransports = () => ({ local: null, lan: null, relayAvailable: true }),
  getDirectCandidateUrls = () => [], getServerId = async () => null, getServerLabel = () => 'OpenChamber', refusesClientKind = () => false,
  verifyAccountGrant, clientRevoker = createClientRevoker({ remoteClients: remote, removeClientPushDevices, reconcileRelay }),
}) => {
  const rateLimiter = createRedeemRateLimiter();
  const requireBrowserSession = createBrowserSessionAuth({ tunnelAuthController: tunnel, uiAuthController: ui });
  const requireApiAuth = createApiAuthGate({ tunnelAuthController: tunnel, uiAuthController: ui });
  const contextOf = (req: Request, res: Response) => ui.resolveAuthContext(req, res, { allowClientAuth: true, allowUrlToken: false });
  const clientIdOf = (context: Context) => context.client?.id || context.clientId || null;
  async function clientOf(context: Context) {
    if (context.client) return context.client;
    const id = clientIdOf(context);
    return id ? (await remote.listClients()).find(client => client.id === id) || null : null;
  }

  async function runWithClientManagementAuth(req: Request, res: Response, next: NextFunction, handler: Handler) {
    try {
      const context = await contextOf(req, res);
      if (context?.type === 'session' || context?.type === 'client') await handler(context);
      else await requireBrowserSession(req, res, () => handler({ type: 'session' }));
    } catch (error) { next(error); }
  }
  async function runWithCreateAuth(req: Request, res: Response, next: NextFunction, handler: Handler, issuesCredential = false) {
    const run: Handler = async context => issuesCredential && context.type === 'session' && requestAccountOf(req)
      ? res.status(403).json({ error: 'A paired device is a local way in; add it after signing in with the password', code: 'account_session' })
      : handler(context);
    try {
      const context = await contextOf(req, res);
      if (context?.type === 'session') await run(context);
      else if (context?.type === 'client') {
        const client = await clientOf(context);
        if (client?.clientKind === 'desktop-local') await run({ ...context, client });
        else res.status(403).json({ error: 'Client tokens cannot create remote clients' });
      } else await requireBrowserSession(req, res, () => run({ type: 'session' }));
    } catch (error) { next(error); }
  }
  async function addRelay(candidates: Candidate[], ensureEnabled: boolean) {
    try {
      const relay = await getRelayPairingCandidate({ ensureEnabled });
      if (relay) candidates.push(relay);
    } catch { return; }
  }

  const locked = (res: Response, error: string) => res.status(403).json({ error, tunnelLocked: true });
  app.get('/auth/session', createSessionStatusHandler(tunnel, ui));
  app.post('/auth/session', (req, res) => tunneled(tunnel, req) ? locked(res, 'Password login is disabled for tunnel scope') : ui.handleSessionCreate(req, res));
  app.post('/auth/url-token', async (req, res, next) => {
    try { await ui.handleUrlAuthToken(req, res); } catch (error) { next(error); }
  });
  app.get('/auth/passkey/status', (req, res) => tunneled(tunnel, req)
    ? res.json({ enabled: false, hasPasskeys: false, passkeyCount: 0, rpID: null, tunnelLocked: true })
    : ui.handlePasskeyStatus(req, res));
  const PASSKEY_LOGIN = 'Passkey login is disabled for tunnel scope';
  app.post('/auth/passkey/authenticate/options', (req, res) => tunneled(tunnel, req) ? locked(res, PASSKEY_LOGIN) : ui.handlePasskeyAuthenticationOptions(req, res));
  app.post('/auth/passkey/authenticate/verify', (req, res) => tunneled(tunnel, req) ? locked(res, PASSKEY_LOGIN) : ui.handlePasskeyAuthenticationVerify(req, res));

  const sessionRoute = (refusal: string, handle: Handle): RequestHandler => async (req, res, next) => {
    if (tunneled(tunnel, req)) return locked(res, refusal);
    try { await ui.requireSessionAuth(req, res, async () => { await handle(req, res); }); } catch (error) { next(error); }
  };
  const PASSKEY_SETUP = 'Passkey setup is disabled for tunnel scope';
  const PASSKEY_MANAGEMENT = 'Passkey management is disabled for tunnel scope';
  app.post('/auth/passkey/register/options', sessionRoute(PASSKEY_SETUP, (req, res) => ui.handlePasskeyRegistrationOptions(req, res)));
  app.post('/auth/passkey/register/verify', sessionRoute(PASSKEY_SETUP, (req, res) => ui.handlePasskeyRegistrationVerify(req, res)));
  app.get('/api/passkeys', sessionRoute(PASSKEY_MANAGEMENT, (req, res) => ui.handlePasskeyList(req, res)));
  app.delete('/api/passkeys/:id', sessionRoute(PASSKEY_MANAGEMENT, (req, res) => ui.handlePasskeyRevoke(req, res)));
  app.patch('/api/passkeys/:id', express.json({ limit: '8kb' }), sessionRoute(PASSKEY_MANAGEMENT, (req, res) => {
    if (!ui.handlePasskeyRename) throw new TypeError('uiAuthController.handlePasskeyRename is not a function');
    return ui.handlePasskeyRename(req, res);
  }));
  app.post('/api/auth/reset', sessionRoute('Global sign-out is disabled for tunnel scope', (req, res) => ui.handleResetAuth(req, res)));

  app.get('/api/client-auth/clients', (req, res, next) => runWithClientManagementAuth(req, res, next, async context => {
    const acting = context.type === 'client' ? await clientOf(context) : null;
    if (context.type === 'client' && acting?.clientKind !== 'desktop-local') return res.json({ clients: acting ? [acting] : [] });
    const clients = await remote.listClients(true);
    const desktop = trustedDesktopLocalClient();
    res.json({ clients: desktop ? [{ ...desktop, label: getServerLabel() }, ...clients] : clients });
  }));
  app.post('/api/client-auth/clients', express.json({ limit: '64kb' }), (req, res, next) => runWithCreateAuth(req, res, next, async context => {
    const creation = resolveClientCreation(readBody(req), refusesClientKind);
    if (!creation.ok) return res.status(creation.status).json(creation.answer);
    const authMethod = context.type === 'client' ? 'desktop' : ui.enabled ? 'password' : 'open';
    const created = await remote.createClient({ label: readBody(req)?.label, clientKind: creation.clientKind, dedupeKey: creation.dedupeKey, authMethod });
    const identity = await readServerIdentity(getServerId);
    uncached(res);
    res.status(201).json({ ...created, ...identity });
  }, true));
  app.delete<unknown, { id: string }>('/api/client-auth/clients/:id', (req, res, next) => runWithClientManagementAuth(req, res, next, async context => {
    const { id } = req.params;
    if (context.type === 'client' && (await clientOf(context))?.clientKind !== 'desktop-local' && clientIdOf(context) !== id) {
      return res.status(403).json({ revoked: false, error: 'Client tokens can only revoke themselves' });
    }
    const owner = context.type === 'session' || clientIdOf(context) === DESKTOP_LOCAL_CLIENT_ID;
    const [client] = await clientRevoker.revoke([id], 'revoked by the user', owner);
    if (!client) return res.status(404).json({ revoked: false, error: 'Client not found' });
    res.json({ revoked: true, client });
  }));
  app.delete('/api/client-auth/clients', (req, res, next) => runWithClientManagementAuth(req, res, next, async context => {
    if (context.type === 'client' && (await clientOf(context))?.clientKind !== 'desktop-local') {
      return res.status(403).json({ purged: 0, error: 'Client tokens cannot purge revoked devices' });
    }
    const revoked = (await remote.listClients()).filter(client => client.revokedAt);
    await removeClientPushDevices(revoked.map(client => client.id));
    const purged = await remote.purgeRevokedClients();
    void reconcileRelay();
    res.json(purged);
  }));

  app.post('/api/client-auth/pairing/sessions', express.json({ limit: '64kb' }), refusePairingByPolicy, (req, res, next) => runWithCreateAuth(req, res, next, async context => {
    const body = readBody(req);
    const candidates: Candidate[] = body?.includeDirect === false ? [] : directCandidates(
      normalizeCandidateUrl(body?.serverUrl), normalizeCandidateUrl(requestOrigin(req)), candidateUrlType, isLoopbackCandidateUrl);
    if (body?.includeRelay !== false) await addRelay(candidates, body?.includeRelay === true);
    const created = await pairing.createPairingSession({
      label: body?.label, clientName: body?.clientName, allowedClientKinds: body?.allowedClientKinds, createdByClientId: clientIdOf(context),
      usesRelay: candidates.some(candidate => candidate.type === 'relay'), localOnly: isLocalOnlyCandidateSet(candidates),
    });
    void reconcileRelay();
    uncached(res);
    const serverId = await readServerId(getServerId);
    res.status(201).json({ ...created, server: { label: getServerLabel(), ...(serverId && { serverId }), candidates } });
  }, true));
  const directUrls = (req: Request) => {
    try {
      const urls = getDirectCandidateUrls(req);
      return Array.isArray(urls) ? urls : [];
    } catch { return []; }
  };
  app.get('/api/client-auth/connection/candidates', (req, res, next) => runWithClientManagementAuth(req, res, next, async context => {
    const candidates: Candidate[] = [];
    for (const direct of directUrls(req)) {
      const url = normalizeCandidateUrl(direct);
      if (url) candidates.push({ type: 'lan', url, priority: 10 });
    }
    const token = getBearerTokenFromRequest(req);
    const bearer = token ? await remote.authenticateBearerToken(token, req) : null;
    const acting = bearer?.client ?? (context.type === 'client' ? await clientOf(context) : null);
    if (acting?.localOnly !== true) await addRelay(candidates, false);
    const identity = await readServerIdentity(getServerId);
    uncached(res);
    res.json({ label: getServerLabel(), ...identity, candidates });
  }));
  app.get('/api/client-auth/pairing/transports', (req, res, next) => runWithCreateAuth(req, res, next, async () => {
    uncached(res);
    res.json(getPairingTransports(req));
  }));
  app.get('/api/client-auth/pairing/sessions', (req, res, next) => runWithCreateAuth(req, res, next, async () => {
    const pending = await pairing.listPendingSessions();
    uncached(res);
    res.json({ pending });
  }));
  app.delete('/api/client-auth/pairing/sessions/:id', (req, res, next) => runWithCreateAuth(req, res, next, async () => {
    const cancelled = await pairing.cancelPairingSession(req.params.id);
    if (!cancelled.cancelled) return res.status(404).json({ cancelled: false, error: 'Pairing session not found' });
    void reconcileRelay();
    res.json(cancelled);
  }));

  const redemption = { express, rateLimiter, requestIp, readBody, requestOrigin, removeClientPushDevices, reconcileRelay, getServerLabel };
  registerPairingRedemptionRoute(app, { ...redemption, clientPairingRuntime: pairing, getServerId });
  registerAccountGrantRoutes(app, {
    ...redemption, verifyAccountGrant, refusesClientKind,
    createClient: input => remote.createClient(input), accountHubsAllowed: () => remote.accountHubsAllowed(),
  });

  app.get('/connect', async (req, res) => {
    try {
      const token = isString(req.query?.t) ? req.query.t : '';
      const settings = await readSettingsFromDiskMigrated();
      const exchange = tunnel.exchangeBootstrapToken({ req, res, token, sessionTtlMs: normalizeTunnelSessionTtlMs(settings?.tunnelSessionTtlMs) });
      uncached(res);
      if (exchange.ok) return res.redirect(302, '/');
      if (exchange.reason !== 'rate-limited') return res.status(401).type('text/plain').send('Connection link is invalid or expired.');
      res.setHeader('Retry-After', String(exchange.retryAfter || 60));
      return res.status(429).type('text/plain').send('Too many attempts. Please try again later.');
    } catch {
      return res.status(500).type('text/plain').send('Failed to process connect request.');
    }
  });
  app.post('/api/system/probe-url', express.json({ limit: '16kb' }), async (req, res, next) => {
    const probe = async () => {
      const url = loopbackUrl(readBody(req)?.url);
      if (!url) return res.status(400).json({ ok: false, error: 'Invalid loopback URL' });
      try {
        const { status } = await fetch(url.toString(), { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(1500) });
        return res.json({ ok: status >= 200 && status < 600, status });
      } catch (error) {
        return res.json({ ok: false, error: (hasProperties(error) && error.message) || 'Probe failed' });
      }
    };
    try { await requireApiAuth(req, res, probe); } catch (error) { next(error); }
  });
  app.use('/api', async (req, res, next) => {
    if (isRouteGatedApiRequest(req)) return next();
    try { await requireApiAuth(req, res, next); } catch (error) { next(error); }
  });
  return { requireApiAuth, runWithClientManagementAuth };
};

export const registerSettingsUtilityRoutes: typeof API.registerSettingsUtilityRoutes = (app, { refreshOpenCodeAfterConfigChange, clientReloadDelayMs }) => {
  app.post('/api/config/reload', async (_req, res) => {
    try {
      console.log('[Server] Manual configuration reload requested');
      const refreshed = await refreshOpenCodeAfterConfigChange('manual configuration reload');
      if (refreshed?.external) return res.json(buildExternalManualRestartResponse('Configuration is saved on disk. Restart your connected OpenCode server to apply the changes.'));
      res.json({ success: true, requiresReload: true, message: 'Configuration reloaded successfully. Refreshing interface…', reloadDelayMs: clientReloadDelayMs });
    } catch (error) {
      console.error('[Server] Failed to reload configuration:', error);
      res.status(500);
      if (!hasProperties(error)) throw new TypeError(`Cannot read properties of ${error} (reading 'message')`);
      res.json({ error: error.message || 'Failed to reload configuration', success: false });
    }
  });
};
