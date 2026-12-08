import { readOpenCodeInfo, isSupportedOpenCodeVersion } from './compatibility.js';
import { createSharedHealthProbe, parseHealthWaitMs, waitForOpenCodeHealth } from './health-wait.js';
import 'express';
import { z } from 'zod';
import { resolveNpmRegistryRequest } from '../npm/npm-registry-config.js';
import fs from 'fs';
import path from 'path';
import {
  buildAppliedResponse,
} from './config-mutation-response.js';
import { getClaudeCliAuthStatus } from './claude-cli-auth.js';
import { outboundProxyUrlSchema, supportsOutboundProxySetting } from '../outbound-proxy.js';
import { OPENCODE_CONFIG_DIR, readConfigLayers } from './config-files.js';
import { settingsSurfaceOf } from '../settings/settings-files.js';
import { compactionUpdateSchema, parseWebSearchSelection } from './config-v2.js';
import { providerDiscoveryOwner } from './provider-discovery-owner.js';
import { machineProviderLabels } from './machine-provider-labels.js';
import { removeMachineProvider } from './machine-provider-removal.js';
import { machineProviderConfigPaths } from './machine-provider-endpoint.js';
import { getWebSearchSource, setCompactionSettings, setMcpSkillsEnabled, setWarmingEnabled, setWebSearchSelection } from './websearch-config.js';
import { createSkillClientFactory } from './skill-body.js';
import { applyMcpSkillsFlag } from './mcp-skills-apply.js';
import {
  CREDENTIAL_LIST_ERROR,
  ENTERPRISE_MODE_ERROR,
  isCredentialListRequest,
  isEnterpriseMode,
  isProviderConnectRequest,
} from '../enterprise-mode.js';
import { discoverProviderModels } from './model-discovery.js';
import { renewProviderAccount } from './login-exchange.js';
import { registeredProviderProjects, registerMachineProviderSetup } from './machine-provider-setup.js';
import { checkProviderRemoval, readDisabledProviders, setProviderDisabled } from './providers.js';
import { registerSettingsProjections } from './settings-projections.js';
import { isHubRequest } from '../upstreams/own-origin.js';
import { vcsInitRefusal, vcsInitRefusalBody } from '../git/repository-root.js';
import { isString, isBoolean } from '../shared/object-guards.js';
import type { Application, RequestHandler } from '../shared/http-contracts.js';
import type { JsonObject } from '../shared/json-values.js';
import type { createOpenCodeResolutionRuntime } from './opencode-resolution-runtime.js';
import type { resolveOpenCodeUpgradeCapability } from './upgrade-capability.js';
import type { OpenCodeCompatibility } from './compatibility.js';
import type { getProviderSources, removeProviderConfig, upsertProviderConfig } from './providers.js';
import type { createProjectDirectoryRuntime } from '../projects/project-directory-runtime.js';
import type { SettingsSurface } from '../settings/settings-files.js';
import type { DiscoverProviderModelsOptions } from './model-discovery.js';

export interface OpenCodeRouteDependencies<Settings extends { opencodeBinary?: unknown } | null, SettingsResponse> {
  crypto: typeof import('node:crypto');
  getOpenCodeResolutionSnapshot: ReturnType<typeof createOpenCodeResolutionRuntime>['getOpenCodeResolutionSnapshot'];
  getOpenCodeUpgradeCapability: () => ReturnType<typeof resolveOpenCodeUpgradeCapability>;
  upgradeOpenCodeCli: () => Promise<void>;
  getOpenCodeCompatibility: () => Promise<OpenCodeCompatibility>;
  installOpenCodeV2: () => Promise<void>;
  formatSettingsResponse: (settings: Settings) => SettingsResponse;
  readSettingsFromDiskMigrated: (options?: { surface?: SettingsSurface | null }) => Promise<Settings>;
  takeSetAsideSettingsFiles: () => string[];
  persistSettings: (update: JsonObject, options?: { surface?: SettingsSurface | null; client?: string | null }) => Promise<SettingsResponse>;
  resolveProjectDirectory: ReturnType<typeof createProjectDirectoryRuntime>['resolveProjectDirectory'];
  getProviderSources: typeof getProviderSources;
  removeProviderConfig: typeof removeProviderConfig;
  upsertProviderConfig: typeof upsertProviderConfig;
  buildOpenCodeUrl: (route: string, prefix: string) => string;
  getOpenCodeAuthHeaders: () => Record<string, string>;
}

interface RouteInputFields {
  version?: unknown;
  error?: unknown;
  disabled?: unknown;
  providerID?: unknown;
  providerId?: unknown;
  config?: unknown;
  scope?: unknown;
  hasCredential?: unknown;
  selection?: unknown;
  enabled?: unknown;
  content?: unknown;
  expectedContent?: unknown;
}
const hasRouteInputFields = (value: unknown): value is RouteInputFields => value != null;
const routeInputFields = <Value>(value: Value) => hasRouteInputFields(value) ? value : undefined;
const isNumber = (value: unknown): value is number => typeof value === 'number';
const isConfigObject = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
interface RouteErrorFields {
  message?: unknown;
  stack?: unknown;
  statusCode?: unknown;
  code?: unknown;
}
const hasRouteErrorFields = (value: unknown): value is RouteErrorFields => value != null;
const optionalErrorFields = <Value>(value: Value) => hasRouteErrorFields(value) ? value : undefined;
const errorFields = <Value>(value: Value, property: 'message' | 'stack' = 'message') => {
  if (hasRouteErrorFields(value)) return value;
  throw new TypeError(`Cannot read properties of ${value} (reading '${property}')`);
};

const OPENCODE_INFO_TIMEOUT_MS = 3_000;

export const registerOpenCodeRoutes = <Settings extends { opencodeBinary?: unknown } | null, SettingsResponse>(app: Application, dependencies: OpenCodeRouteDependencies<Settings, SettingsResponse>) => {
  const {
    crypto: _crypto,
    getOpenCodeResolutionSnapshot,
    getOpenCodeUpgradeCapability,
    upgradeOpenCodeCli,
    getOpenCodeCompatibility,
    installOpenCodeV2,
    formatSettingsResponse,
    readSettingsFromDiskMigrated,
    takeSetAsideSettingsFiles,
    persistSettings,
    resolveProjectDirectory,
    getProviderSources,
    removeProviderConfig,
    upsertProviderConfig,
    buildOpenCodeUrl,
    getOpenCodeAuthHeaders,
  } = dependencies;

  let authLibrary: typeof import('./auth.js') | null = null;
  const getAuthLibrary = async () => {
    if (!authLibrary) {
      authLibrary = await import('./auth.js');
    }
    return authLibrary;
  };

  const parseVersionForComparison = <Value>(value: Value) => {
    const normalized = String(value || '').replace(/^v/, '').split('+')[0] ?? '';
    const prereleaseIndex = normalized.indexOf('-');
    const core = prereleaseIndex >= 0 ? normalized.slice(0, prereleaseIndex) : normalized;
    const parts = core.split('.').map((part) => {
      const parsed = Number.parseInt(part || '0', 10);
      return Number.isFinite(parsed) ? parsed : 0;
    });
    return { parts, prerelease: prereleaseIndex >= 0 };
  };

  const compareVersions = (left: string, right: string) => {
    const a = parseVersionForComparison(left);
    const b = parseVersionForComparison(right);
    const length = Math.max(a.parts.length, b.parts.length);
    for (let index = 0; index < length; index += 1) {
      const diff = (a.parts[index] || 0) - (b.parts[index] || 0);
      if (diff !== 0) return diff;
    }
    if (a.prerelease !== b.prerelease) return a.prerelease ? -1 : 1;
    return 0;
  };

  const fetchLatestOpenCodeVersion = async () => {
    const request = resolveNpmRegistryRequest('@opencode/cli', 'latest');
    const response = await fetch(request.url, {
      headers: { Accept: 'application/json', ...request.headers },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      throw new Error(`OpenCode npm registry responded with ${response.status}`);
    }
    const payload: unknown = await response.json();
    const fields = routeInputFields(payload);
    const version = isString(fields?.version) ? fields.version.trim().replace(/^v/, '') : '';
    if (!version) throw new Error('Failed to resolve latest OpenCode version');
    return version;
  };

  registerSettingsProjections(app, { readSettingsFromDiskMigrated, persistSettings }, settingsSurfaceOf);

  app.get('/api/config/settings', async (req, res) => {
    try {
      const surface = settingsSurfaceOf(req);
      const settings = await readSettingsFromDiskMigrated({ surface });
      const setAside = takeSetAsideSettingsFiles();
      const response = {
        ...formatSettingsResponse(settings),
        outboundProxySupported: supportsOutboundProxySetting() && surface !== 'mobile' && surface !== 'vscode',
      };
      res.json(setAside.length > 0 ? { ...response, settingsFilesSetAside: setAside } : response);
    } catch (error) {
      console.error('Failed to read settings:', error);
      res.status(500).json({ error: 'Failed to read settings' });
    }
  });

  app.get('/api/config/opencode-resolution', async (_req, res) => {
    try {
      const settings = await readSettingsFromDiskMigrated();
      const resolution = await getOpenCodeResolutionSnapshot(settings);
      res.json(resolution);
    } catch (error) {
      console.error('Failed to resolve OpenCode binary:', error);
      res.status(500).json({ error: 'Failed to resolve OpenCode binary' });
    }
  });

  app.get('/api/opencode/compatibility', async (_req, res) => {
    try { res.json(await getOpenCodeCompatibility()); }
    catch { res.status(503).json({ error: 'Could not check OpenCode compatibility.' }); }
  });

  let installInFlight: Promise<boolean> | null = null;
  app.post('/api/opencode/install-v2', async (_req, res) => {
    try {
      if (!installInFlight) {
        installInFlight = (async () => {
          const compatibility = await getOpenCodeCompatibility();
          if (!compatibility.canInstall) return false;
          await installOpenCodeV2();
          return true;
        })().finally(() => { installInFlight = null; });
      }
      const installed = await installInFlight;
      if (!installed) return res.status(409).json({ success: false, error: 'Automatic OpenCode v2 installation is unavailable for this runtime.' });
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ success: false, error: 'OpenCode v2 installation or restart failed. Retry or use the installation guide.' });
    }
  });

  let upgradeInFlight: Promise<void> | null = null;
  app.post('/api/opencode/upgrade', async (_req, res) => {
    const capability = getOpenCodeUpgradeCapability();
    if (!capability.supported) {
      const bundled = capability.reason === 'bundled';
      const pinned = capability.reason === 'policy';
      return res.status(409).json({
        success: false,
        code: bundled ? 'OPENCODE_UPGRADE_MANAGED_BY_OPENCHAMBER' : 'OPENCODE_UPGRADE_UNSUPPORTED',
        error: bundled
          ? 'OpenCode is bundled with OpenChamber Desktop and updates with the app.'
          : pinned
            ? 'Your administrator manages this OpenCode installation.'
            : 'This OpenCode runtime cannot be upgraded by OpenChamber.',
      });
    }
    try {
      if (!upgradeInFlight) {
        upgradeInFlight = upgradeOpenCodeCli().finally(() => { upgradeInFlight = null; });
      }
      await upgradeInFlight;
      return res.json({ success: true });
    } catch (error) {
      return res.status(500).json({ success: false, error: errorFields(error).message });
    }
  });

  app.get('/api/opencode/upgrade-status', async (_req, res) => {
    try {
      const capability = getOpenCodeUpgradeCapability();
      const [healthResponse, latestVersion] = await Promise.all([
        fetch(buildOpenCodeUrl('/api/info', ''), {
          method: 'GET',
          headers: { Accept: 'application/json', ...getOpenCodeAuthHeaders() },
          signal: AbortSignal.timeout(OPENCODE_INFO_TIMEOUT_MS),
        }),
        fetchLatestOpenCodeVersion().catch(() => null),
      ]);
      const rawInfo: unknown = await healthResponse.json().catch(() => null);
      const info = routeInputFields(rawInfo);
      if (!healthResponse.ok) {
        return res.status(healthResponse.status).json({
          available: null,
          error: info?.error || healthResponse.statusText || 'Failed to read OpenCode version',
        });
      }
      const currentVersion = isString(info?.version) ? info.version.replace(/^v/, '') : null;
      if (!currentVersion || !latestVersion) {
        return res.json({ available: null, currentVersion, latestVersion: latestVersion || null, upgrade: capability });
      }
      const available = capability.reason === 'bundled' || capability.reason === 'policy'
        ? false
        : compareVersions(latestVersion, currentVersion) > 0;
      return res.json({
        available,
        currentVersion,
        latestVersion,
        upgrade: capability,
      });
    } catch (error) {
      return res.status(500).json({
        available: null,
        error: error instanceof Error ? error.message : 'Failed to check OpenCode upgrade status',
      });
    }
  });

  const probeOpenCodeHealth = async () => {
    try {
      const healthResponse = await fetch(buildOpenCodeUrl('/api/info', ''), {
        method: 'GET',
        headers: { Accept: 'application/json', ...getOpenCodeAuthHeaders() },
        signal: AbortSignal.timeout(OPENCODE_INFO_TIMEOUT_MS),
      });
      const rawInfo: unknown = await healthResponse.json().catch(() => null);
      const info = routeInputFields(rawInfo);
      if (!healthResponse.ok) {
        return {
          healthy: false,
          status: healthResponse.status,
          body: { healthy: false, error: info?.error || healthResponse.statusText || 'OpenCode health check failed' },
        };
      }
      const parsed = await readOpenCodeInfo(Response.json(rawInfo));
      const healthy = parsed !== null && isSupportedOpenCodeVersion(parsed.version);
      return { healthy, final: true, status: 200, body: { healthy } };
    } catch (error) {
      return {
        healthy: false,
        status: 503,
        body: { healthy: false, error: error instanceof Error ? error.message : 'OpenCode health check failed' },
      };
    }
  };

  const sharedOpenCodeHealthProbe = createSharedHealthProbe({ probe: probeOpenCodeHealth });

  app.get('/api/opencode/health', async (req, res) => {
    let clientGone = false;
    res.on('close', () => { clientGone = true; });
    const result = await waitForOpenCodeHealth({
      probe: sharedOpenCodeHealthProbe,
      waitMs: parseHealthWaitMs(req.query?.wait),
      isAborted: () => clientGone,
    });
    if (clientGone) return;
    return res.status(result.status).json(result.body);
  });

  app.get('/api/opencode/version', async (_req, res) => {
    try {
      const healthResponse = await fetch(buildOpenCodeUrl('/api/info', ''), {
        method: 'GET',
        headers: { Accept: 'application/json', ...getOpenCodeAuthHeaders() },
        signal: AbortSignal.timeout(OPENCODE_INFO_TIMEOUT_MS),
      });
      const rawInfo: unknown = await healthResponse.json().catch(() => null);
      const info = routeInputFields(rawInfo);
      if (!healthResponse.ok) {
        return res.status(healthResponse.status).json({
          version: null,
          error: info?.error || healthResponse.statusText || 'Failed to read OpenCode version',
        });
      }
      const version = isString(info?.version) ? info.version.replace(/^v/, '') : null;
      return res.json({ version });
    } catch (error) {
      return res.status(500).json({
        version: null,
        error: error instanceof Error ? error.message : 'Failed to read OpenCode version',
      });
    }
  });

  app.put<JsonObject | null | undefined>('/api/config/settings', async (req, res) => {
    const surface = settingsSurfaceOf(req);
    if (req.body && Object.hasOwn(req.body, 'outboundProxyUrl')) {
      if (isEnterpriseMode()) {
        res.status(403).json({ error: ENTERPRISE_MODE_ERROR, code: 'enterprise_mode' });
        return;
      }
      if (!outboundProxyUrlSchema.safeParse(req.body.outboundProxyUrl).success) {
        res.status(400).json({ error: 'Enter an HTTP or HTTPS proxy URL without credentials or a path.' });
        return;
      }
      if (surface === 'mobile' || surface === 'vscode') {
        res.status(403).json({ error: 'The outbound proxy cannot be changed from this client.' });
        return;
      }
      if (!supportsOutboundProxySetting()) {
        res.status(501).json({ error: 'This server runtime cannot apply a saved outbound proxy. Configure the launch environment instead.' });
        return;
      }
    }
    try {
      const client = z.string().regex(/^[A-Za-z0-9-]{1,64}$/).safeParse(req.query.client).data ?? null;
      const updated = await persistSettings(req.body ?? {}, { surface, client });
      res.json(updated);
    } catch (error) {
      console.error('[API:PUT /api/config/settings] Failed to save settings:', error);
      console.error('[API:PUT /api/config/settings] Error stack:', errorFields(error, 'stack').stack);
      res.status(500).json({ error: 'Failed to save settings' });
    }
  });

  app.get('/api/provider/disabled', (_req, res) => {
    try {
      return res.json({ providers: readDisabledProviders(null), enterpriseMode: isEnterpriseMode() });
    } catch (error) {
      console.error('Failed to read disabled providers:', error);
      return res.status(500).json({ error: 'Failed to read disabled providers' });
    }
  });

  app.put<unknown, { providerId: string }>('/api/provider/:providerId/disabled', async (req, res) => {
    if (isHubRequest(req) && isEnterpriseMode()) return res.status(403).json({ error: ENTERPRISE_MODE_ERROR, code: 'enterprise_mode' });
    const body = routeInputFields(req.body);
    if (!isBoolean(body?.disabled)) {
      return res.status(400).json({ error: 'disabled must be true or false' });
    }
    try {
      const providers = setProviderDisabled(req.params.providerId, body.disabled, null);
      return res.json({ providers, ...buildAppliedResponse('Provider updated.') });
    } catch (error) {
      if (optionalErrorFields(error)?.statusCode === 400) return res.status(400).json({ error: errorFields(error).message });
      console.error('Failed to update disabled providers:', error);
      return res.status(500).json({ error: 'Failed to update disabled providers' });
    }
  });

  app.get<unknown, { providerId: string }>(['/api/provider/:providerId/source', '/api/provider/:providerId/source/machine'], async (req, res) => {
    try {
      const { providerId } = req.params;
      if (!providerId) {
        return res.status(400).json({ error: 'Provider ID is required' });
      }

      const headerDirectory = req.get('x-opencode-directory');
      const queryDirectory = Array.isArray(req.query?.directory)
        ? req.query.directory[0]
        : req.query?.directory;
      const requestedDirectory = headerDirectory || queryDirectory || null;

      let directory = null;
      const resolved = await resolveProjectDirectory(req);
      if (resolved.directory) {
        directory = resolved.directory;
      } else if (requestedDirectory) {
        return res.status(400).json({ error: resolved.error });
      }

      const sources = getProviderSources(providerId, directory);
      const { getProviderAuth } = await getAuthLibrary();
      sources.sources.auth.exists = providerId === 'claude-code'
        ? getClaudeCliAuthStatus().connected
        : Boolean(await getProviderAuth(providerId));

      const pairedView = isHubRequest(req) || req.path.endsWith('/machine');
      return res.json({
        providerId,
        sources: pairedView ? { ...sources.sources, editableLabels: machineProviderLabels(providerId, directory) !== null } : sources.sources,
        config: pairedView ? null : sources.config,
        inheritedCanonical: sources.inheritedCanonical,
      });
    } catch (error) {
      console.error('Failed to get provider sources:', error);
      return res.status(500).json({ error: errorFields(error).message || 'Failed to get provider sources' });
    }
  });

  const refuseInEnterpriseMode: RequestHandler = (_req, res, next) => (
    isEnterpriseMode() ? res.status(403).json({ error: ENTERPRISE_MODE_ERROR, code: 'enterprise_mode' }) : next()
  );
  app.use((req, res, next) => (
    isProviderConnectRequest(req.method ?? '', req.path) ? refuseInEnterpriseMode(req, res, next) : next()
  ));

  app.use((req, res, next) => (
    isCredentialListRequest(req.method ?? '', req.path)
      ? res.status(403).json({ error: CREDENTIAL_LIST_ERROR, code: 'credential_list_refused' })
      : next()
  ));

  app.use(async (req, res, next) => {
    const refusal = await vcsInitRefusal(req.method ?? '', req.originalUrl, req.headers);
    return refusal ? res.status(400).json(vcsInitRefusalBody(refusal)) : next();
  });

  app.put('/api/provider', refuseInEnterpriseMode, async (req, res) => {
    try {
      const body = routeInputFields(req.body);
      const providerID = isString(body?.providerID)
        ? body.providerID.trim()
        : (isString(body?.providerId) ? body.providerId.trim() : '');
      const config = body?.config;
      const scope = isString(body?.scope) ? body.scope : 'user';

      if (!providerID) {
        return res.status(400).json({ error: 'Provider ID is required' });
      }
      if (!isConfigObject(config)) {
        return res.status(400).json({ error: 'Provider config is required' });
      }
      if (scope !== 'user' && scope !== 'project' && scope !== 'custom') {
        return res.status(400).json({ error: 'Invalid scope' });
      }

      const headerDirectory = req.get('x-opencode-directory');
      const queryDirectory = Array.isArray(req.query?.directory)
        ? req.query.directory[0]
        : req.query?.directory;
      const requestedDirectory = headerDirectory || queryDirectory || null;

      let directory = null;
      if (scope === 'project' || requestedDirectory) {
        const resolved = await resolveProjectDirectory(req);
        if (!resolved.directory) {
          return res.status(400).json({ error: resolved.error || 'Working directory is required' });
        }
        directory = resolved.directory;
      } else {
        const resolved = await resolveProjectDirectory(req);
        if (resolved.directory) {
          directory = resolved.directory;
        }
      }

      const { getProviderAuth } = await getAuthLibrary();
      const hasStoredAuth = body?.hasCredential === true || Boolean(await getProviderAuth(providerID));
      const upsertResult = upsertProviderConfig(providerID, config, directory, scope, { hasStoredAuth });

      return res.json({
        ...buildAppliedResponse(
          `Provider ${providerID} saved.`,
        ),
        providerId: upsertResult.providerId,
        path: upsertResult.path,
        config: upsertResult.config,
      });
    } catch (error) {
      const failure = optionalErrorFields(error);
      const status = isNumber(failure?.statusCode) ? failure.statusCode : 500;
      console.error('Failed to upsert provider config:', error);
      return res.status(status).json({ error: errorFields(error).message || 'Failed to save provider config' });
    }
  });

  const machineClientFor = createSkillClientFactory(getOpenCodeAuthHeaders, buildOpenCodeUrl);
  const readRegisteredProjects = async () => registeredProviderProjects.parse(await readSettingsFromDiskMigrated());
  registerMachineProviderSetup(app, refuseInEnterpriseMode, resolveProjectDirectory, machineClientFor, readRegisteredProjects);

  app.post<unknown, { credentialId: string }>('/api/provider/accounts/:credentialId/renew', refuseInEnterpriseMode, async (req, res) => {
    const credentialId = isString(req.params?.credentialId) ? req.params.credentialId.trim() : '';
    if (!credentialId) {
      return res.status(400).json({ error: 'Credential ID is required' });
    }
    try {
      const result = await renewProviderAccount(credentialId);
      return res.json(result);
    } catch (error) {
      console.error('Failed to renew provider account:', error);
      return res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to renew provider account' });
    }
  });
  app.post('/api/provider/discover-models', refuseInEnterpriseMode, async (req, res) => {
    try {
      const body = routeInputFields(req.body);
      const providerID = isString(body?.providerID) ? body.providerID.trim() : '';
      let storedApiKey: DiscoverProviderModelsOptions['storedApiKey'] = null;
      let storedBaseURL: DiscoverProviderModelsOptions['storedBaseURL'];
      let storedKeyIsLiteral = false;
      if (providerID) {
        const resolved = await resolveProjectDirectory(req);
        if (req.query.directory && !resolved.directory) return res.status(404).json({ error: 'The selected checkout is unavailable.' });
        try {
          const { getProviderAuth } = await getAuthLibrary();
          const storedAuth = await getProviderAuth(providerID);
          const owner = providerDiscoveryOwner(providerID, resolved.directory || null);
          if (owner.authorized) {
            storedBaseURL = owner.url;
            storedKeyIsLiteral = storedAuth?.type === 'api';
            storedApiKey = storedAuth?.type === 'api' ? storedAuth.key : owner.inlineKey ?? owner.env.map((name) => process.env[name]).find(Boolean);
            if (!owner.inlineKey) storedKeyIsLiteral = true;
          }
        } catch {
          storedApiKey = null;
        }
      }
      return res.json(await discoverProviderModels(req.body, { storedApiKey, storedBaseURL, storedKeyIsLiteral }));
    } catch (error) {
      const failure = optionalErrorFields(error);
      const status = isNumber(failure?.statusCode) ? failure.statusCode : 500;
      return res.status(status).json({
        error: error instanceof Error ? error.message : 'Failed to discover provider models',
        code: isString(failure?.code) ? failure.code : 'discovery_failed',
      });
    }
  });

  app.get('/api/config/websearch', async (req, res) => {
    try {
      if (req.query.scope === 'machine') {
        const config = readConfigLayers(null).mergedConfig.websearch;
        const selection = config === false ? false : isConfigObject(config) && isString(config.provider) ? config.provider : null;
        return res.json({ projectPath: null, selection });
      }
      const resolved = await resolveProjectDirectory(req);
      if (req.query.directory && !resolved.directory) return res.status(404).json({ error: 'The selected checkout is unavailable.' });
      const source = getWebSearchSource(resolved.directory || null);
      if (req.query.view !== 'selection') return res.json(source);
      const client = createSkillClientFactory(getOpenCodeAuthHeaders, buildOpenCodeUrl)(resolved.directory || null);
      const entries = await client.config.get();
      const config = entries.flatMap((entry) => entry.type === 'document' && entry.info.websearch !== undefined ? [entry.info.websearch] : []).at(-1);
      return res.json({ ...source, selection: config === false ? false : config?.provider ?? null });
    } catch (error) {
      console.error('Failed to read the web search config source:', error);
      return res.status(500).json({ error: errorFields(error).message || 'Failed to read the web search config source' });
    }
  });

  app.put('/api/config/websearch', async (req, res) => {
    const selection = parseWebSearchSelection(routeInputFields(req.body)?.selection);
    if (selection === undefined) {
      return res.status(400).json({ error: 'selection must be false, null, "random" or a provider id' });
    }
    try {
      if (req.query.directory && req.query.scope !== 'machine') {
        const resolved = await resolveProjectDirectory(req);
        if (!resolved.directory) return res.status(404).json({ error: 'The selected checkout is unavailable.' });
        if (getWebSearchSource(resolved.directory).projectPath) return res.status(409).json({ error: 'The selected project overrides web search.' });
      }
      const result = setWebSearchSelection(selection);
      return res.json({ success: true, changed: result.changed });
    } catch (error) {
      console.error('Failed to save the web search choice:', error);
      return res.status(500).json({ error: errorFields(error).message || 'Failed to save the web search choice' });
    }
  });

  app.put('/api/config/warming', (req, res) => {
    const enabled = routeInputFields(req.body)?.enabled;
    if (!isBoolean(enabled)) {
      return res.status(400).json({ error: 'enabled must be a boolean' });
    }
    try {
      const result = setWarmingEnabled(enabled);
      return res.json({ success: true, changed: result.changed });
    } catch (error) {
      console.error('Failed to save session warming:', error);
      return res.status(500).json({ error: errorFields(error).message || 'Failed to save session warming' });
    }
  });

  app.get('/api/config/skill-mcp', (_req, res) => {
    try {
      const config = readConfigLayers(null).mergedConfig;
      return res.json({ enabled: z.object({ mcp_skills: z.literal(true) }).safeParse(config.experimental).success });
    } catch {
      return res.sendStatus(500);
    }
  });
  app.put('/api/config/skill-mcp', async (req, res) => {
    const enabled = routeInputFields(req.body)?.enabled;
    if (!isBoolean(enabled)) {
      return res.status(400).json({ error: 'enabled must be a boolean' });
    }
    try {
      const { changed, path: configPath } = setMcpSkillsEnabled(enabled);
      if (changed) await applyMcpSkillsFlag(createSkillClientFactory(getOpenCodeAuthHeaders, buildOpenCodeUrl), configPath, enabled).catch((error) => console.warn('MCP skills apply on the next OpenCode start:', error));
      return res.json({ success: true, changed });
    } catch (error) {
      console.error('Failed to save MCP skills:', error);
      return res.status(500).json({ error: errorFields(error).message || 'Failed to save MCP skills' });
    }
  });

  app.put('/api/config/compaction', (req, res) => {
    const parsed = compactionUpdateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'buffer must be a token count, a share such as "20%" or null, keepTokens a token count or null, auto and background booleans' });
    }
    try {
      const result = setCompactionSettings(parsed.data);
      return res.json({ success: true, changed: result.changed });
    } catch (error) {
      console.error('Failed to save compaction settings:', error);
      return res.status(500).json({ error: errorFields(error).message || 'Failed to save compaction settings' });
    }
  });

  const removeProviderFromAllLayers = (providerId: string, directory: string | null) => {
    let removed = false;
    while (removeProviderConfig(providerId, directory, 'user')) removed = true;
    if (directory && removeProviderConfig(providerId, directory, 'project')) removed = true;
    if (removeProviderConfig(providerId, directory, 'custom')) removed = true;
    return removed;
  };

  app.get('/api/provider/:providerId/removal-check', refuseInEnterpriseMode, async (req, res) => {
    const target = await resolveProjectDirectory(req);
    if (!target.directory && req.query.machineOnly !== '1') return res.sendStatus(404);
    try {
      return res.json({ removable: checkProviderRemoval(req.params.providerId ?? '', target.directory) });
    } catch {
      return res.status(409).json({ error: 'The provider configuration could not be read or is read-only.' });
    }
  });

  app.delete('/api/provider/:providerId/auth', refuseInEnterpriseMode, async (req, res) => {
    try {
      const { providerId } = req.params;
      if (!providerId) {
        return res.status(400).json({ error: 'Provider ID is required' });
      }

      const scope = isString(req.query?.scope) ? req.query.scope : 'auth';
      const headerDirectory = req.get('x-opencode-directory');
      const queryDirectory = Array.isArray(req.query?.directory)
        ? req.query.directory[0]
        : req.query?.directory;
      const requestedDirectory = headerDirectory || queryDirectory || null;
      let directory = null;

      if (scope === 'project' || requestedDirectory) {
        const resolved = await resolveProjectDirectory(req);
        if (!resolved.directory) {
          return res.status(400).json({ error: resolved.error });
        }
        directory = resolved.directory;
      } else {
        const resolved = await resolveProjectDirectory(req);
        if (resolved.directory) {
          directory = resolved.directory;
        }
      }

      let removed = false;
      if (scope === 'auth') {
        return res.status(409).json({
          error: 'OpenCode 2 stores provider credentials itself. Disconnect the provider in Settings, which asks OpenCode to remove it.',
          code: 'PROVIDER_CREDENTIAL_OWNED_BY_OPENCODE',
        });
      } else if (scope === 'user' || scope === 'project' || scope === 'custom') {
        removed = removeProviderConfig(providerId, directory, scope);
      } else if (scope === 'machine') {
        const target = directory;
        const failure = await removeMachineProvider(providerId, target, () => target
          ? removeProviderConfig(providerId, target, 'project') : removeProviderFromAllLayers(providerId, null),
          async () => machineProviderConfigPaths(machineClientFor(target), await readRegisteredProjects(), target));
        if (failure) return res.status(failure.status).json({ error: failure.error });
        removed = true;
      } else if (scope === 'all') {
        removed = removeProviderFromAllLayers(providerId, directory);
      } else {
        return res.status(400).json({ error: 'Invalid scope' });
      }

      if (removed) {
        return res.json(Object.assign({ success: true, removed }, buildAppliedResponse('Provider disconnected successfully.')));
      }

      return res.json({
        success: true,
        removed,
        requiresReload: false,
        message: 'Provider was not connected',
      });
    } catch (error) {
      console.error('Failed to disconnect provider:', error);
      return res.status(500).json({ error: errorFields(error).message || 'Failed to disconnect provider' });
    }
  });

  const AGENTS_MD_PATH = path.join(OPENCODE_CONFIG_DIR, 'AGENTS.md');
  const MAX_BEHAVIOR_PROMPT_SIZE = 1024 * 1024;

  app.get('/api/behavior/agents-md', async (_req, res) => {
    try {
      try {
        await fs.promises.access(AGENTS_MD_PATH);
      } catch {
        return res.json({ content: '', exists: false, path: AGENTS_MD_PATH });
      }
      const content = await fs.promises.readFile(AGENTS_MD_PATH, 'utf8');
      return res.json({ content, exists: true, path: AGENTS_MD_PATH });
    } catch (error) {
      console.error('Failed to read AGENTS.md:', error);
      return res.status(500).json({ error: 'Failed to read AGENTS.md' });
    }
  });

  app.put('/api/behavior/agents-md', async (req, res) => {
    try {
      const body = routeInputFields(req.body);
      const content = isString(body?.content) ? body.content : '';

      if (content.length > MAX_BEHAVIOR_PROMPT_SIZE) {
        return res.status(413).json({ error: `Content exceeds maximum size of ${MAX_BEHAVIOR_PROMPT_SIZE} bytes` });
      }

      if (req.body && Object.prototype.hasOwnProperty.call(req.body, 'expectedContent')) {
        const expected = body?.expectedContent;
        let current = null;
        try {
          current = await fs.promises.readFile(AGENTS_MD_PATH, 'utf8');
        } catch (error) {
          if (optionalErrorFields(error)?.code !== 'ENOENT') throw error;
        }
        if (current !== expected) {
          return res.status(409).json({
            error: 'AGENTS.md changed on disk since it was loaded',
            code: 'AGENTS_MD_CONFLICT',
          });
        }
      }

      const parentDir = path.dirname(AGENTS_MD_PATH);
      try {
        await fs.promises.access(parentDir);
      } catch {
        await fs.promises.mkdir(parentDir, { recursive: true });
      }

      await fs.promises.writeFile(AGENTS_MD_PATH, content, 'utf8');

      return res.json(buildAppliedResponse(
        'AGENTS.md saved.',
      ));
    } catch (error) {
      console.error('Failed to write AGENTS.md:', error);
      return res.status(500).json({ error: errorFields(error).message || 'Failed to write AGENTS.md' });
    }
  });
};
