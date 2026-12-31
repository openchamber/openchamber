import { z } from 'zod';
import { binding } from '../../native.js';
import { isEnterpriseMode } from '../enterprise-mode.js';
import { requestAccountOf } from '../client-auth/client-connections.js';
import { isString } from '../shared/guards.js';
import type { RequestHandler } from '../shared/http-contracts.js';
import type { createTunnelRoutesRuntime as Create, TunnelRoutesDependencies as Options, NormalizedTunnelRouteRequest } from '../../../contracts/lib/tunnels/routes.js';
export type * from '../../../contracts/lib/tunnels/routes.js';

type Settings = Awaited<ReturnType<Options['readSettingsFromDiskMigrated']>>;
type Auth = Options['tunnelAuthController'];
type Source = { hostname: string | undefined; token: string; tokenProvided: boolean; hostnameProvided: boolean };
type Route = { mode: string | null; provider: string | null; url: string | null };
const query = z.looseObject({ provider: z.string().optional().catch(undefined), mode: z.string().optional().catch(undefined) });
type Fields = z.infer<typeof query>;
const input = binding<(params: Fields, body: Fields, settings: Settings, normalize: Options['normalizeManagedRemoteTunnelHostname']) => Source>('account.tunnelInput');
const choose = binding<(source: Source, host: string | undefined, runtime: string, saved: string, stored: string | undefined) => string>('account.tunnelToken');
const saved = binding<(rows: unknown[], normalize: Options['normalizeManagedRemoteTunnelHostname']) => boolean>('account.tunnelSaved');
const replace = binding<(auth: Auth, id: string | null, previous: Route, next: Route, crypto: Options['crypto']) => {
  replacedTunnel: boolean; replaced: Route | null; revokedBootstrapCount: number; invalidatedSessionCount: number;
}>('account.tunnelReplace');
const sync = binding<(auth: Auth, host: string | null, mode: string, url: string, crypto: Options['crypto']) => void>('account.tunnelSync');
const enterprise = 'External tunnels are not available in enterprise mode. Pair devices on your network or through your own relay instead.';
const password = 'A UI password is required before starting a public tunnel. Restart OpenChamber with --ui-password.';
const text = (value: Settings[string]) => isString(value) ? value : undefined;
const trim = (value: Settings[string]) => text(value)?.trim() ?? '';
const finite = z.number().finite();
const base = '/api/openchamber/tunnel';

export const createTunnelRoutesRuntime: typeof Create = options => {
  const { tunnelService: service, tunnelAuthController: auth, tunnelProviderRegistry: registry,
    TunnelServiceError, readSettingsFromDiskMigrated: read, readManagedRemoteTunnelConfigFromDisk: profiles,
    normalizeTunnelProvider, normalizeTunnelMode, normalizeManagedRemoteTunnelHostname: hostnameOf,
    TUNNEL_PROVIDER_CLOUDFLARE: cloud, normalizeOptionalPath, normalizeTunnelBootstrapTtlMs: bootstrap,
    normalizeTunnelSessionTtlMs: session, getRuntimeManagedRemoteTunnelToken: runtimeToken, getActivePort } = options;
  const path = (value: Settings[string]) => normalizeOptionalPath(value === null ? null : text(value));
  const preferred = async (value: Settings[string]) => normalizeTunnelProvider(trim(value) ? text(value)
    : service.resolveActiveProvider() || text((await read())?.tunnelProvider));
  function ttl(settings: Settings, body: Fields = {}) {
    const connect = finite.safeParse(body.connectTtlMs).data;
    const lifetime = finite.safeParse(body.sessionTtlMs).data;
    return {
      bootstrapTtlMs: (connect === undefined ? undefined : bootstrap(connect)) ??
        (settings?.tunnelBootstrapTtlMs === null ? null : bootstrap(settings?.tunnelBootstrapTtlMs)),
      sessionTtlMs: (lifetime === undefined ? undefined : session(lifetime)) ?? session(settings?.tunnelSessionTtlMs),
    };
  }
  async function parameters(provider: string, params: Fields, body: Fields, settings: Settings, doctor: boolean) {
    const presetId = trim(params.managedRemoteTunnelPresetId);
    const configPath = path(params.configPath) ?? path(settings?.managedLocalTunnelConfigPath);
    const source = input(params, body, settings ?? {}, hostnameOf);
    const hasSavedManagedRemoteProfile = doctor && (saved((await profiles()).tunnels, hostnameOf) || params.hasSavedManagedRemoteProfile === '1');
    const stored = provider === cloud ? await options.resolveManagedRemoteTunnelToken({ presetId, hostname: source.hostname }) : '';
    const token = choose(source, options.getRuntimeManagedRemoteTunnelHostname(), runtimeToken(), stored, text(settings?.managedRemoteTunnelToken));
    return { ...source, token, configPath, hasSavedManagedRemoteProfile };
  }
  async function startTunnelWithNormalizedRequest(request: NormalizedTunnelRouteRequest) {
    if (isEnterpriseMode()) throw Object.assign(new Error(enterprise), { code: 'enterprise_mode' });
    if (!options.hasUiPassword) throw new Error(password);
    const { provider, mode, intent, configPath, token, hostname, httpsPort, selectedPresetId, selectedPresetName } = request;
    if (provider === cloud && mode === options.TUNNEL_MODE_MANAGED_REMOTE) {
      options.setRuntimeManagedRemoteTunnelHostname(hostname);
      options.setRuntimeManagedRemoteTunnelToken(token);
      if (token && hostname) await options.upsertManagedRemoteTunnelToken({
        id: selectedPresetId || hostname, name: selectedPresetName || hostname, hostname, token,
      });
    }
    const result = await service.start({ provider, mode, intent, configPath, token, hostname, httpsPort });
    console.log(`Tunnel active (${result.provider}): ${result.publicUrl}`);
    return { publicUrl: result.publicUrl, mode: result.activeMode, provider: result.provider, providerMetadata: result.providerMetadata };
  }
  const doctor: RequestHandler<Fields> = async (req, res) => {
    try {
      const params = query.parse(req.query || {});
      const provider = await preferred(params.provider);
      const mode = trim(params.mode).toLowerCase() || null;
      const fields = await parameters(provider, params, req.body || {}, await read(), true);
      const adapter = registry.get(provider);
      if (!adapter) throw new TunnelServiceError('provider_unsupported', `Unsupported tunnel provider: ${provider}`);
      if (mode && !adapter.capabilities?.modes?.some(entry => entry.key === mode)) {
        throw new TunnelServiceError('mode_unsupported', `Provider '${provider}' does not support mode '${mode}'`);
      }
      const { providerChecks, modes } = await adapter.diagnose({ mode, ...fields });
      return res.json({ ok: true, provider, providerChecks, modes: mode ? modes.filter(row => row.mode === mode) : modes });
    } catch (error) {
      if (error instanceof TunnelServiceError) return res.status(400).json({ ok: false, error: error.message, code: error.code });
      console.warn('Tunnel doctor failed:', error);
      return res.status(500).json({ ok: false, error: 'Failed to run tunnel doctor' });
    }
  };
  const status: RequestHandler = async (_req, res) => {
    try {
      const settings = await read();
      const configured = normalizeTunnelMode(text(settings?.tunnelMode));
      const hostname = hostnameOf(settings?.managedRemoteTunnelHostname);
      const { tunnels } = await profiles();
      const hasManagedRemoteTunnelToken = Boolean(runtimeToken().length || tunnels.length || trim(settings?.managedRemoteTunnelToken));
      const ttlConfig = ttl(settings);
      const sessions = auth.listTunnelSessions();
      const provider = service.resolveActiveProvider() || normalizeTunnelProvider(text(settings?.tunnelProvider));
      const url = service.getPublicUrl();
      const mode = url ? normalizeTunnelMode(service.resolveActiveMode()) : configured;
      if (url) {
        let host = null;
        try { host = new options.URL(url).hostname.toLowerCase(); } catch { host = null; }
        sync(auth, host, mode, url, options.crypto);
      }
      const token = url ? auth.getBootstrapStatus() : { hasBootstrapToken: false, bootstrapExpiresAt: null };
      return res.json({
        active: Boolean(url), ...(!url && { enterpriseMode: isEnterpriseMode() }), url: url || null, mode, provider,
        providerMetadata: url ? service.getProviderMetadata() : null, hasManagedRemoteTunnelToken,
        managedRemoteTunnelHostname: hostname || null,
        managedRemoteTunnelPresets: tunnels.map(({ id, name, hostname }) => ({ id, name, hostname })),
        managedRemoteTunnelTokenPresetIds: tunnels.map(row => row.id), ...token, policy: 'tunnel-gated',
        activeTunnelMode: url ? mode : auth.getActiveTunnelMode() || null, activeSessions: url ? auth.listTunnelSessions() : sessions,
        localPort: getActivePort(), ttlConfig,
      });
    } catch { return res.status(500).json({ error: 'Failed to get tunnel status' }); }
  };
  const start: RequestHandler<Fields> = async (req, res) => {
    if (isEnterpriseMode()) return res.status(403).json({ ok: false, code: 'enterprise_mode', error: enterprise });
    if (!options.hasUiPassword) return res.status(403).json({ ok: false, code: 'ui_password_required', error: password });
    try {
      const settings = await read();
      const body = req.body ?? {};
      const raw = trim(body.provider).toLowerCase();
      if (raw && !registry.get(raw)) return res.status(422).json({ ok: false, error: `Unsupported tunnel provider: ${raw}`, code: 'provider_unsupported' });
      const provider = normalizeTunnelProvider(text(body.provider ?? settings?.tunnelProvider));
      const mode = text(body.mode ?? settings?.tunnelMode)?.trim().toLowerCase() ?? normalizeTunnelMode(undefined);
      if (trim(body.mode) && !options.isSupportedTunnelMode(mode)) {
        return res.status(422).json({ ok: false, error: `Unsupported tunnel mode: ${mode}`, code: 'mode_unsupported' });
      }
      const { hostname, token, configPath } = await parameters(provider, body, body, settings, false);
      const ttlConfig = ttl(settings, body);
      const ports = registry.get(provider)?.capabilities?.modes?.find(entry => entry.key === mode)?.httpsPorts;
      const port = finite.safeParse(settings?.tunnelHttpsPort).data;
      const httpsPort = body.httpsPort ?? (port !== undefined && ports?.includes(port) ? port : undefined);
      const id = auth.getActiveTunnelId();
      const previous = { mode: auth.getActiveTunnelMode(), provider: service.resolveActiveProvider(), url: service.getPublicUrl() };
      const result = await startTunnelWithNormalizedRequest({
        provider, mode, intent: text(body.intent)?.trim().toLowerCase(), hostname, token, configPath, httpsPort,
        selectedPresetId: trim(body.managedRemoteTunnelPresetId), selectedPresetName: trim(body.managedRemoteTunnelPresetName),
      });
      const next = { mode, provider: result.provider, url: result.publicUrl };
      const changes = replace(auth, id, previous, next, options.crypto);
      const issued = auth.issueBootstrapToken({ ttlMs: ttlConfig.bootstrapTtlMs, account: requestAccountOf(req) });
      const { tunnels } = await profiles();
      return res.json({
        ok: true, url: next.url, mode, provider: next.provider, providerMetadata: result.providerMetadata,
        managedRemoteTunnelHostname: next.provider === cloud ? hostname || null : null,
        managedRemoteTunnelTokenPresetIds: next.provider === cloud ? tunnels.map(row => row.id) : [],
        connectUrl: `${next.url.replace(/\/$/, '')}/connect?t=${encodeURIComponent(issued.token)}`,
        bootstrapExpiresAt: issued.expiresAt, ...changes, policy: 'tunnel-gated', activeTunnelMode: mode,
        activeSessions: auth.listTunnelSessions(), localPort: getActivePort(), ttlConfig,
      });
    } catch (error) {
      console.error('Failed to start tunnel:', error);
      if (!service.getPublicUrl()) { options.setActiveTunnelController(null); auth.clearActiveTunnel(); }
      if (!(error instanceof TunnelServiceError)) return res.status(500).json({ ok: false, error: 'Failed to start tunnel', code: 'startup_failed' });
      const status = error.code === 'missing_dependency' ? 400 :
        ['validation_error', 'provider_unsupported', 'mode_unsupported'].includes(error.code) ? 422 : 500;
      return res.status(status).json({ ok: false, error: error.message, code: error.code, approvalUrl: error.details?.approvalUrl });
    }
  };
  return {
    startTunnelWithNormalizedRequest,
    registerRoutes(app) {
      app.get(`${base}/check`, async (req, res) => {
        try {
          const provider = await preferred(req.query?.provider);
          const info = await service.checkAvailability(provider);
          res.json({ available: info.available, provider, version: info.version || null, dependency: info.dependency || null,
            installCommand: info.installCommand || null, installUrl: info.installUrl || null, platform: info.platform || process.platform, message: info.message || null });
        } catch (error) {
          console.warn('Tunnel dependency check failed:', error);
          res.json({ available: false, provider: null, version: null, dependency: null, installCommand: null, installUrl: null, platform: process.platform, message: null });
        }
      });
      app.post(`${base}/doctor`, doctor);
      app.get(`${base}/doctor`, doctor);
      app.get(`${base}/providers`, (_req, res) => res.json({ providers: registry.listCapabilities() }));
      app.get(`${base}/status`, status);
      app.put<Fields>(`${base}/managed-remote-token`, async (req, res) => {
        try {
          const id = trim(req.body?.presetId);
          const name = trim(req.body?.presetName);
          const hostname = hostnameOf(req.body?.managedRemoteTunnelHostname);
          const token = trim(req.body?.managedRemoteTunnelToken);
          if (!id || !name || !hostname || !token) {
            return res.status(400).json({ ok: false, error: 'presetId, presetName, managedRemoteTunnelHostname and managedRemoteTunnelToken are required' });
          }
          await options.upsertManagedRemoteTunnelToken({ id, name, hostname, token });
          return res.json({ ok: true, managedRemoteTunnelTokenPresetIds: (await profiles()).tunnels.map(row => row.id) });
        } catch { return res.status(500).json({ ok: false, error: 'Failed to save managed remote tunnel token' }); }
      });
      app.post(`${base}/start`, start);
      app.post(`${base}/stop`, (_req, res) => {
        const id = auth.getActiveTunnelId();
        const counts = id ? auth.revokeTunnelArtifacts(id) : { revokedBootstrapCount: 0, invalidatedSessionCount: 0 };
        if (options.getActiveTunnelController()) {
          console.log('Stopping active tunnel (user requested)...');
          service.stop();
        }
        auth.clearActiveTunnel();
        res.json({ ok: true, revokedBootstrapCount: counts.revokedBootstrapCount, invalidatedSessionCount: counts.invalidatedSessionCount });
      });
    },
  };
};
