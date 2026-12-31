import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { CREDENTIAL_LIST_ERROR, ENTERPRISE_MODE_ERROR, isCredentialListRequest, isEnterpriseMode, isProviderConnectRequest } from '../enterprise-mode.js';
import { vcsInitRefusal, vcsInitRefusalBody } from '../git/repository-root.js';
import { resolveNpmRegistryRequest } from '../npm/npm-registry-config.js';
import { outboundProxyUrlSchema, supportsOutboundProxySetting } from '../outbound-proxy.js';
import { settingsSurfaceOf } from '../settings/settings-files.js';
import { isBoolean, isString } from '../shared/object-guards.js';
import { isHubRequest } from '../upstreams/own-origin.js';
import { compareVersions } from '../version-order.js';
import { getProviderAuth } from './auth.js';
import { registerBehaviorConfigRoutes } from './behavior-config-routes.js';
import { getClaudeCliAuthStatus } from './claude-cli-auth.js';
import { isSupportedOpenCodeVersion, readOpenCodeInfo } from './compatibility.js';
import { OPENCODE_CONFIG_DIR } from './config-files.js';
import { buildAppliedResponse } from './config-mutation-response.js';
import { createSharedHealthProbe, parseHealthWaitMs, waitForOpenCodeHealth } from './health-wait.js';
import { renewProviderAccount } from './login-exchange.js';
import { machineProviderConfigPaths } from './machine-provider-endpoint.js';
import { machineProviderLabels } from './machine-provider-labels.js';
import { removeMachineProvider } from './machine-provider-removal.js';
import { registeredProviderProjects, registerMachineProviderSetup } from './machine-provider-setup.js';
import { discoverProviderModels, type DiscoverProviderModelsOptions } from './model-discovery.js';
import { providerDiscoveryOwner } from './provider-discovery-owner.js';
import { checkProviderRemoval, readDisabledProviders, setProviderDisabled } from './providers.js';
import { errorFields, optionalErrorFields, routeInputFields } from './route-inputs.js';
import { registerSettingsProjections } from './settings-projections.js';
import { createSkillClientFactory } from './skill-body.js';
import type { OpenCodeRouteDependencies, registerOpenCodeRoutes as Register } from '../../../contracts/lib/opencode/routes.js';
import type { Request, RequestHandler, Response as Reply } from '../shared/http-contracts.js';
import type { JsonObject } from '../shared/json-values.js';
export type * from '../../../contracts/lib/opencode/routes.js';

type Dependencies = OpenCodeRouteDependencies<null, unknown>;
type Capability = ReturnType<Dependencies['getOpenCodeUpgradeCapability']>;
type Remove = Dependencies['removeProviderConfig'];
type Surface = ReturnType<typeof settingsSurfaceOf>;
interface Answer { status: number; body: object }
interface ProviderInput { providerID: string; config: Parameters<Dependencies['upsertProviderConfig']>[1]; scope: 'user' | 'project' | 'custom' }
interface ProviderParams { providerId: string }

const refuseUpgrade = binding<(capability: Capability, res: Reply) => boolean>('core.opencodeUpgradeRefusal');
const versionAnswer = binding<<Info>(upstream: Response, info: Info, field: 'available' | 'healthy' | 'version', failure: string,
  latest?: string | null, capability?: Capability, compare?: typeof compareVersions) => Answer>('core.opencodeVersion');
const policy = { isEnterpriseMode, ENTERPRISE_MODE_ERROR, outboundProxyUrlSchema, supportsOutboundProxySetting };
const refuseSettings = binding<<Body>(api: typeof policy, body: Body, surface: Surface, res: Reply) => boolean>('core.opencodeSettingsRefusal');
const providerInput = binding<<Body>(body: Body, res: Reply) => ProviderInput | null>('core.opencodeProviderInput');
const removeEverywhere = binding<(remove: Remove, id: string, directory: string | null) => boolean>('core.opencodeProviderRemove');
const failed = binding<<E>(action: string, res: Reply, error: E, known: boolean) => void>('core.opencodeRouteFailure');

const INFO_TIMEOUT_MS = 3_000;
const MAX_PROMPT_SIZE = 1024 * 1024;
const clientName = z.string().regex(/^[A-Za-z0-9-]{1,64}$/);
const reason = <E>(error: E, fallback: string) => error instanceof Error ? error.message : fallback;
const enterprise = (res: Reply) => res.status(403).json({ error: ENTERPRISE_MODE_ERROR, code: 'enterprise_mode' });
const refuseInEnterpriseMode: RequestHandler = (_req, res, next) => isEnterpriseMode() ? enterprise(res) : next();

function route<Params = Record<string, string>>(action: string, run: (req: Request<unknown, Params>, res: Reply) => Reply | void | Promise<Reply | void>) {
  return async (req: Request<unknown, Params>, res: Reply) => {
    try { await run(req, res); } catch (error) { failed(action, res, error, error instanceof Error); }
  };
}
function requestedDirectory(req: Pick<Request, 'get' | 'query'>) {
  const { directory } = req.query ?? {};
  return req.get('x-opencode-directory') || (Array.isArray(directory) ? directory[0] : directory) || null;
}
async function latestVersion() {
  const request = resolveNpmRegistryRequest('@opencode/cli', 'latest');
  const response = await fetch(request.url, {
    headers: { Accept: 'application/json', ...request.headers }, signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`OpenCode npm registry responded with ${response.status}`);
  const value = routeInputFields(await response.json())?.version;
  const version = isString(value) ? value.trim().replace(/^v/, '') : '';
  if (!version) throw new Error('Failed to resolve latest OpenCode version');
  return version;
}
function singleFlight<T>(work: () => Promise<T>) {
  let running: Promise<T> | null = null;
  return () => running ??= work().finally(() => { running = null; });
}

export const registerOpenCodeRoutes: typeof Register = (app, dependencies) => {
  const { getOpenCodeResolutionSnapshot, getOpenCodeUpgradeCapability, upgradeOpenCodeCli, getOpenCodeCompatibility, installOpenCodeV2,
    formatSettingsResponse, readSettingsFromDiskMigrated, takeSetAsideSettingsFiles, persistSettings, resolveProjectDirectory,
    getProviderSources, removeProviderConfig, upsertProviderConfig, buildOpenCodeUrl, getOpenCodeAuthHeaders } = dependencies;

  const requestInfo = () => fetch(buildOpenCodeUrl('/api/info', ''), {
    method: 'GET', headers: { Accept: 'application/json', ...getOpenCodeAuthHeaders() }, signal: AbortSignal.timeout(INFO_TIMEOUT_MS),
  });
  const readInfo = (response: Response) => response.json().catch(() => null);

  registerSettingsProjections(app, {
    readSettingsFromDiskMigrated, persistSettings: (update, options) => persistSettings(update, options),
  }, settingsSurfaceOf);

  app.get('/api/config/settings', route('settings', async (req, res) => {
    const surface = settingsSurfaceOf(req);
    const settings = await readSettingsFromDiskMigrated({ surface });
    const setAside = takeSetAsideSettingsFiles();
    const response = {
      ...formatSettingsResponse(settings),
      outboundProxySupported: supportsOutboundProxySetting() && surface !== 'mobile' && surface !== 'vscode',
    };
    res.json(setAside.length > 0 ? { ...response, settingsFilesSetAside: setAside } : response);
  }));
  app.get('/api/config/opencode-resolution', route('resolution', async (_req, res) => {
    res.json(await getOpenCodeResolutionSnapshot(await readSettingsFromDiskMigrated()));
  }));
  app.get('/api/opencode/compatibility', async (_req, res) => {
    try { res.json(await getOpenCodeCompatibility()); }
    catch { res.status(503).json({ error: 'Could not check OpenCode compatibility.' }); }
  });

  const install = singleFlight(async () => {
    const { canInstall } = await getOpenCodeCompatibility();
    if (canInstall) await installOpenCodeV2();
    return canInstall;
  });
  app.post('/api/opencode/install-v2', async (_req, res) => {
    try {
      if (await install()) return res.json({ success: true });
      return res.status(409).json({ success: false, error: 'Automatic OpenCode v2 installation is unavailable for this runtime.' });
    } catch {
      return res.status(500).json({ success: false, error: 'OpenCode v2 installation or restart failed. Retry or use the installation guide.' });
    }
  });
  const upgrade = singleFlight(() => upgradeOpenCodeCli());
  app.post('/api/opencode/upgrade', async (_req, res) => {
    if (refuseUpgrade(getOpenCodeUpgradeCapability(), res)) return;
    try {
      await upgrade();
      return res.json({ success: true });
    } catch (error) {
      return res.status(500).json({ success: false, error: errorFields(error).message });
    }
  });

  app.get('/api/opencode/upgrade-status', async (_req, res) => {
    const failure = 'Failed to check OpenCode upgrade status';
    try {
      const capability = getOpenCodeUpgradeCapability();
      const [response, latest] = await Promise.all([requestInfo(), latestVersion().catch(() => null)]);
      const { status, body } = versionAnswer(response, await readInfo(response), 'available', 'Failed to read OpenCode version',
        latest, capability, compareVersions);
      return res.status(status).json(body);
    } catch (error) {
      return res.status(500).json({ available: null, error: reason(error, failure) });
    }
  });
  const probe = createSharedHealthProbe({ probe: async () => {
    const failure = 'OpenCode health check failed';
    try {
      const response = await requestInfo();
      const raw = await readInfo(response);
      if (!response.ok) return { healthy: false, ...versionAnswer(response, raw, 'healthy', failure) };
      const info = await readOpenCodeInfo(Response.json(raw));
      const healthy = info !== null && isSupportedOpenCodeVersion(info.version);
      return { healthy, final: true, status: 200, body: { healthy } };
    } catch (error) {
      return { healthy: false, status: 503, body: { healthy: false, error: reason(error, failure) } };
    }
  } });
  app.get('/api/opencode/health', async (req, res) => {
    let gone = false;
    res.on('close', () => { gone = true; });
    const { status, body } = await waitForOpenCodeHealth({ probe, waitMs: parseHealthWaitMs(req.query?.wait), isAborted: () => gone });
    if (!gone) return res.status(status).json(body);
  });
  app.get('/api/opencode/version', async (_req, res) => {
    const failure = 'Failed to read OpenCode version';
    try {
      const response = await requestInfo();
      const { status, body } = versionAnswer(response, await readInfo(response), 'version', failure);
      return res.status(status).json(body);
    } catch (error) {
      return res.status(500).json({ version: null, error: reason(error, failure) });
    }
  });

  app.put<JsonObject | null | undefined>('/api/config/settings', async (req, res) => {
    const surface = settingsSurfaceOf(req);
    if (refuseSettings(policy, req.body, surface, res)) return;
    try {
      const client = clientName.safeParse(req.query.client).data ?? null;
      res.json(await persistSettings(req.body ?? {}, { surface, client }));
    } catch (error) {
      console.error('[API:PUT /api/config/settings] Failed to save settings:', error);
      console.error('[API:PUT /api/config/settings] Error stack:', errorFields(error, 'stack').stack);
      res.status(500).json({ error: 'Failed to save settings' });
    }
  });

  app.get('/api/provider/disabled', route('disabled', (_req, res) =>
    res.json({ providers: readDisabledProviders(null), enterpriseMode: isEnterpriseMode() })));
  app.put<unknown, ProviderParams>('/api/provider/:providerId/disabled', async (req, res) => {
    if (isHubRequest(req) && isEnterpriseMode()) return enterprise(res);
    const disabled = routeInputFields(req.body)?.disabled;
    if (!isBoolean(disabled)) return res.status(400).json({ error: 'disabled must be true or false' });
    return route<ProviderParams>('disable', () =>
      res.json({ providers: setProviderDisabled(req.params.providerId, disabled, null), ...buildAppliedResponse('Provider updated.') }))(req, res);
  });
  app.get<unknown, ProviderParams>(['/api/provider/:providerId/source', '/api/provider/:providerId/source/machine'], route('sources', async (req, res) => {
    const { providerId } = req.params;
    if (!providerId) return res.status(400).json({ error: 'Provider ID is required' });
    const requested = requestedDirectory(req);
    const resolved = await resolveProjectDirectory(req);
    if (!resolved.directory && requested) return res.status(400).json({ error: resolved.error });
    const directory = resolved.directory || null;
    const { sources, config, inheritedCanonical } = getProviderSources(providerId, directory);
    sources.auth.exists = providerId === 'claude-code' ? getClaudeCliAuthStatus().connected : Boolean(await getProviderAuth(providerId));
    const paired = isHubRequest(req) || req.path.endsWith('/machine');
    return res.json({
      providerId, sources: paired ? { ...sources, editableLabels: machineProviderLabels(providerId, directory) !== null } : sources,
      config: paired ? null : config, inheritedCanonical,
    });
  }));

  app.use((req, res, next) => isProviderConnectRequest(req.method ?? '', req.path) ? refuseInEnterpriseMode(req, res, next) : next());
  app.use((req, res, next) => isCredentialListRequest(req.method ?? '', req.path)
    ? res.status(403).json({ error: CREDENTIAL_LIST_ERROR, code: 'credential_list_refused' }) : next());
  app.use(async (req, res, next) => {
    const refusal = await vcsInitRefusal(req.method ?? '', req.originalUrl, req.headers);
    return refusal ? res.status(400).json(vcsInitRefusalBody(refusal)) : next();
  });

  app.put('/api/provider', refuseInEnterpriseMode, route('save', async (req, res) => {
    const input = providerInput(req.body, res);
    if (!input) return;
    const { providerID, config, scope } = input;
    const requested = requestedDirectory(req);
    const resolved = await resolveProjectDirectory(req);
    if (!resolved.directory && (scope === 'project' || requested)) {
      return res.status(400).json({ error: resolved.error || 'Working directory is required' });
    }
    const hasStoredAuth = routeInputFields(req.body)?.hasCredential === true || Boolean(await getProviderAuth(providerID));
    const saved = upsertProviderConfig(providerID, config, resolved.directory || null, scope, { hasStoredAuth });
    return res.json({ ...buildAppliedResponse(`Provider ${providerID} saved.`), providerId: saved.providerId, path: saved.path, config: saved.config });
  }));

  const clientFor = createSkillClientFactory(getOpenCodeAuthHeaders, buildOpenCodeUrl);
  const readProjects = async () => registeredProviderProjects.parse(await readSettingsFromDiskMigrated());
  registerMachineProviderSetup(app, refuseInEnterpriseMode, resolveProjectDirectory, clientFor, readProjects);

  app.post<unknown, { credentialId: string }>('/api/provider/accounts/:credentialId/renew', refuseInEnterpriseMode, async (req, res) => {
    const id = isString(req.params?.credentialId) ? req.params.credentialId.trim() : '';
    if (!id) return res.status(400).json({ error: 'Credential ID is required' });
    return route<{ credentialId: string }>('renew', async () => res.json(await renewProviderAccount(id)))(req, res);
  });

  async function storedDiscovery(providerID: string, directory: string | null): Promise<DiscoverProviderModelsOptions> {
    const stored: DiscoverProviderModelsOptions = { storedApiKey: null, storedKeyIsLiteral: false };
    try {
      const auth = await getProviderAuth(providerID);
      const owner = providerDiscoveryOwner(providerID, directory);
      if (!owner.authorized) return stored;
      stored.storedBaseURL = owner.url;
      stored.storedKeyIsLiteral = auth?.type === 'api' || !owner.inlineKey;
      stored.storedApiKey = auth?.type === 'api' ? auth.key : owner.inlineKey ?? owner.env.map(name => process.env[name]).find(Boolean);
    } catch { stored.storedApiKey = null; }
    return stored;
  }
  app.post('/api/provider/discover-models', refuseInEnterpriseMode, route('discover', async (req, res) => {
    const value = routeInputFields(req.body)?.providerID;
    const providerID = isString(value) ? value.trim() : '';
    if (!providerID) return res.json(await discoverProviderModels(req.body, { storedApiKey: null, storedKeyIsLiteral: false }));
    const { directory } = await resolveProjectDirectory(req);
    if (req.query.directory && !directory) return res.status(404).json({ error: 'The selected checkout is unavailable.' });
    return res.json(await discoverProviderModels(req.body, await storedDiscovery(providerID, directory || null)));
  }));

  registerBehaviorConfigRoutes(app, resolveProjectDirectory, clientFor);

  app.get('/api/provider/:providerId/removal-check', refuseInEnterpriseMode, async (req, res) => {
    const { directory } = await resolveProjectDirectory(req);
    if (!directory && req.query.machineOnly !== '1') return res.sendStatus(404);
    try { return res.json({ removable: checkProviderRemoval(req.params.providerId ?? '', directory) }); }
    catch { return res.status(409).json({ error: 'The provider configuration could not be read or is read-only.' }); }
  });
  app.delete('/api/provider/:providerId/auth', refuseInEnterpriseMode, route('disconnect', async (req, res) => {
    const { providerId } = req.params;
    if (!providerId) return res.status(400).json({ error: 'Provider ID is required' });
    const scope = isString(req.query?.scope) ? req.query.scope : 'auth';
    const requested = requestedDirectory(req);
    const resolved = await resolveProjectDirectory(req);
    if (!resolved.directory && (scope === 'project' || requested)) return res.status(400).json({ error: resolved.error });
    const directory = resolved.directory || null;
    let removed = true;
    switch (scope) {
      case 'auth': return res.status(409).json({
        error: 'OpenCode 2 stores provider credentials itself. Disconnect the provider in Settings, which asks OpenCode to remove it.',
        code: 'PROVIDER_CREDENTIAL_OWNED_BY_OPENCODE',
      });
      case 'user': case 'project': case 'custom':
        removed = removeProviderConfig(providerId, directory, scope);
        break;
      case 'machine': {
        const failure = await removeMachineProvider(providerId, directory, () => directory
          ? removeProviderConfig(providerId, directory, 'project') : removeEverywhere(removeProviderConfig, providerId, null),
        async () => machineProviderConfigPaths(clientFor(directory), await readProjects(), directory));
        if (failure) return res.status(failure.status).json({ error: failure.error });
        break;
      }
      case 'all':
        removed = removeEverywhere(removeProviderConfig, providerId, directory);
        break;
      default: return res.status(400).json({ error: 'Invalid scope' });
    }
    if (removed) return res.json(Object.assign({ success: true, removed }, buildAppliedResponse('Provider disconnected successfully.')));
    return res.json({ success: true, removed, requiresReload: false, message: 'Provider was not connected' });
  }));

  const file = path.join(OPENCODE_CONFIG_DIR, 'AGENTS.md');
  app.get('/api/behavior/agents-md', route('readAgents', async (_req, res) => {
    try { await fs.promises.access(file); }
    catch { return res.json({ content: '', exists: false, path: file }); }
    return res.json({ content: await fs.promises.readFile(file, 'utf8'), exists: true, path: file });
  }));
  app.put('/api/behavior/agents-md', route('writeAgents', async (req, res) => {
    const body = routeInputFields(req.body);
    const content = isString(body?.content) ? body.content : '';
    if (content.length > MAX_PROMPT_SIZE) return res.status(413).json({ error: `Content exceeds maximum size of ${MAX_PROMPT_SIZE} bytes` });
    if (body && Object.hasOwn(body, 'expectedContent')) {
      const current = await fs.promises.readFile(file, 'utf8').catch(error => {
        if (optionalErrorFields(error)?.code !== 'ENOENT') throw error;
        return null;
      });
      if (current !== body.expectedContent) {
        return res.status(409).json({ error: 'AGENTS.md changed on disk since it was loaded', code: 'AGENTS_MD_CONFLICT' });
      }
    }
    const folder = path.dirname(file);
    await fs.promises.access(folder).catch(() => fs.promises.mkdir(folder, { recursive: true }));
    await fs.promises.writeFile(file, content, 'utf8');
    return res.json(buildAppliedResponse('AGENTS.md saved.'));
  }));
};
