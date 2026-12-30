import { z } from 'zod';
import {
  EMPTY_HARNESS_CAPABILITIES,
  HARNESS_CONTRACT_VERSION,
  HarnessError,
  HarnessInstanceConfigSchema,
  type HarnessAdapter,
  type HarnessCatalog,
  type HarnessCatalogRequest,
  type HarnessDiagnostic,
  type HarnessDiagnosticContext,
  type HarnessInstanceConfig,
  type HarnessListResponse,
  type HarnessModel,
  type HarnessSettingsSource,
  type HarnessSnapshot,
} from './contracts.js';
import { PiHarnessAdapter, type PiHarnessAdapterOptions } from './adapters/pi/adapter.js';
import { ClaudeHarnessAdapter, type ClaudeHarnessAdapterOptions } from './adapters/claude/adapter.js';
import { CodexHarnessAdapter, type CodexHarnessAdapterOptions } from './adapters/codex/adapter.js';
import { AcpHarnessAdapter, type AcpHarnessAdapterOptions } from './adapters/acp/adapter.js';
import { OmpHarnessAdapter, type OmpHarnessAdapterOptions } from './adapters/omp/adapter.js';
import { MuseHarnessAdapter, type MuseHarnessAdapterOptions } from './adapters/muse/adapter.js';
import { BUILTIN_HARNESS_PROVIDERS, BUILTIN_PROVIDER_BY_ID, type BuiltinHarnessProvider } from './providers.js';

const DEFAULT_CACHE_TTL_MS = 30_000;
const DEFAULT_LIST_WAIT_MS = 2_000;
const DEFAULT_REFRESH_TIMEOUT_MS = 30_000;
const DEFAULT_SNAPSHOT_WAIT_MS = 30_000;

interface HarnessEntry {
  id: string;
  kind: string;
  label: string;
  description?: string | undefined;
  source: 'builtin' | 'config';
  enabled: boolean;
  order?: number | undefined;
  config: HarnessInstanceConfig;
  adapter: HarnessAdapter | null;
  configurationError?: HarnessError | undefined;
  docsUrl?: string | undefined;
}

export interface ResolvedHarness {
  id: string;
  kind: string;
  label: string;
  description?: string | undefined;
  source: 'builtin' | 'config';
  enabled: boolean;
  adapter: HarnessAdapter;
  config: HarnessInstanceConfig;
  docsUrl?: string | undefined;
}

interface CachedSnapshot {
  snapshot: HarnessSnapshot;
  expiresAt: number;
}

interface RefreshResult {
  snapshot: HarnessSnapshot;
  error?: HarnessError | undefined;
}

export interface HarnessRegistryOptions {
  readSettings?: () => Promise<HarnessSettingsSource> | HarnessSettingsSource;
  now?: () => number;
  cacheTtlMs?: number;
  adapterFactory?: (config: HarnessInstanceConfig) => HarnessAdapter;
}

interface ParseResult {
  valid: HarnessInstanceConfig[];
  invalid: Array<{ id: string; kind: string; label: string; error: HarnessError }>;
}

const candidateSchema = z.object({
  id: z.string().optional(),
  kind: z.string().optional(),
  label: z.string().optional(),
}).passthrough();

const buildErrorSnapshot = (entry: HarnessEntry, error: HarnessError): HarnessSnapshot => {
  const snapshot: HarnessSnapshot = {
    id: entry.id,
    kind: entry.kind,
    label: entry.label,
    source: entry.source,
    status: error.code === 'HARNESS_UNAVAILABLE' ? 'unavailable' : 'error',
    enabled: entry.enabled,
    capabilities: entry.adapter?.capabilities ?? EMPTY_HARNESS_CAPABILITIES,
    diagnosticAvailable: Boolean(entry.adapter?.getDiagnostic),
    error: error.toPayload(),
  };
  if (entry.config.command) snapshot.command = [...entry.config.command];
  if (entry.description) snapshot.description = entry.description;
  const docsUrl = entry.docsUrl ?? entry.adapter?.docsUrl;
  if (docsUrl) snapshot.docsUrl = docsUrl;
  if (entry.order !== undefined) snapshot.order = entry.order;
  return snapshot;
};

const buildLoadingSnapshot = (entry: HarnessEntry): HarnessSnapshot => {
  const snapshot: HarnessSnapshot = {
    id: entry.id,
    kind: entry.kind,
    label: entry.label,
    source: entry.source,
    status: 'loading',
    enabled: entry.enabled,
    capabilities: entry.adapter?.capabilities ?? EMPTY_HARNESS_CAPABILITIES,
    diagnosticAvailable: Boolean(entry.adapter?.getDiagnostic),
  };
  if (entry.config.command) snapshot.command = [...entry.config.command];
  if (entry.description) snapshot.description = entry.description;
  const docsUrl = entry.docsUrl ?? entry.adapter?.docsUrl;
  if (docsUrl) snapshot.docsUrl = docsUrl;
  if (entry.order !== undefined) snapshot.order = entry.order;
  return snapshot;
};

const applyModelOverrides = (catalog: HarnessCatalog, config: HarnessInstanceConfig): HarnessCatalog => {
  let models: HarnessModel[] = catalog.models;
  if (config.models && config.models.length > 0) {
    models = [...config.models];
  }
  if (config.additionalModels && config.additionalModels.length > 0) {
    const merged = [...models];
    for (const addition of config.additionalModels) {
      const index = merged.findIndex((model) => model.id === addition.id);
      if (index === -1) merged.push(addition);
      else merged[index] = { ...merged[index], ...addition };
    }
    models = merged;
  }
  return { ...catalog, models };
};

const applyCatalogOptions = (catalog: HarnessCatalog, config: HarnessInstanceConfig): HarnessCatalog => {
  if (!config.options || Object.keys(config.options).length === 0) return catalog;
  return { ...catalog, defaultOptions: { ...(catalog.defaultOptions ?? {}), ...config.options } };
};

const parseInstanceConfigs = (rawSettings: HarnessSettingsSource | null): ParseResult => {
  const rawEntries = rawSettings?.agentHarnesses;
  if (!Array.isArray(rawEntries)) return { valid: [], invalid: [] };
  const valid: HarnessInstanceConfig[] = [];
  const invalid: ParseResult['invalid'] = [];
  for (const [index, raw] of rawEntries.entries()) {
    const parsed = HarnessInstanceConfigSchema.safeParse(raw);
    if (!parsed.success) {
      const candidate = candidateSchema.safeParse(raw);
      const candidateId = candidate.success && candidate.data.id && /^[a-z][a-z0-9-]{0,63}$/.test(candidate.data.id)
        ? candidate.data.id
        : `invalid-${index}`;
      invalid.push({
        id: candidateId,
        kind: candidate.success && candidate.data.kind ? candidate.data.kind : 'unknown',
        label: candidate.success && candidate.data.label ? candidate.data.label : candidateId,
        error: new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', `Invalid harness instance configuration at index ${index}`),
      });
      continue;
    }
    const data = parsed.data;
    const config: HarnessInstanceConfig = { id: data.id, kind: data.kind };
    if (data.label) config.label = data.label;
    if (data.description) config.description = data.description;
    if (data.command) config.command = data.command;
    if (data.env) config.env = data.env;
    if (data.options) config.options = data.options;
    if (data.models) config.models = data.models;
    if (data.additionalModels) config.additionalModels = data.additionalModels;
    if (data.disallowedTools) config.disallowedTools = data.disallowedTools;
    if (data.enabled !== undefined) config.enabled = data.enabled;
    if (data.order !== undefined) config.order = data.order;
    if (data.instanceSettings) config.instanceSettings = data.instanceSettings;
    valid.push(config);
  }
  return { valid, invalid };
};

export function createHarnessRegistry(options: HarnessRegistryOptions = {}) {
  const now = options.now ?? (() => Date.now());
  const cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
  const cache = new Map<string, CachedSnapshot>();
  const pendingRefreshes = new Map<string, Promise<RefreshResult>>();
  const defaultFactory = (config: HarnessInstanceConfig): HarnessAdapter => {
    const builtin = BUILTIN_PROVIDER_BY_ID.get(config.id);
    const label = config.label ?? builtin?.label ?? config.id;
    const docsUrl = builtin?.docsUrl;
    if (config.kind === 'pi') {
      const adapterOptions: PiHarnessAdapterOptions = { id: config.id, now };
      if (config.command) adapterOptions.command = config.command;
      if (config.env) adapterOptions.env = config.env;
      if (config.options) adapterOptions.options = config.options;
      if (docsUrl) adapterOptions.docsUrl = docsUrl;
      return new PiHarnessAdapter(adapterOptions);
    }
    if (config.kind === 'claude') {
      const adapterOptions: ClaudeHarnessAdapterOptions = { id: config.id, now };
      if (config.command) adapterOptions.command = config.command;
      if (config.env) adapterOptions.env = config.env;
      if (config.options) adapterOptions.options = config.options;
      if (docsUrl) adapterOptions.docsUrl = docsUrl;
      return new ClaudeHarnessAdapter(adapterOptions);
    }
    if (config.kind === 'codex') {
      const adapterOptions: CodexHarnessAdapterOptions = { id: config.id, now };
      if (config.command) adapterOptions.command = config.command;
      if (config.env) adapterOptions.env = config.env;
      if (config.options) adapterOptions.options = config.options;
      if (docsUrl) adapterOptions.docsUrl = docsUrl;
      return new CodexHarnessAdapter(adapterOptions);
    }
    if (config.kind === 'acp') {
      const adapterOptions: AcpHarnessAdapterOptions = {
        id: config.id,
        kind: 'acp',
        label,
        defaultCommand: builtin?.command ?? config.command ?? [],
        now,
      };
      if (config.command) adapterOptions.command = config.command;
      if (config.env) adapterOptions.env = config.env;
      if (config.options) adapterOptions.options = config.options;
      if (docsUrl) adapterOptions.docsUrl = docsUrl;
      if (builtin?.defaultModes) adapterOptions.defaultModes = builtin.defaultModes;
      return new AcpHarnessAdapter(adapterOptions);
    }
    if (config.kind === 'omp') {
      const adapterOptions: OmpHarnessAdapterOptions = { id: config.id, now };
      if (config.command) adapterOptions.command = config.command;
      if (config.env) adapterOptions.env = config.env;
      if (config.options) adapterOptions.options = config.options;
      if (docsUrl) adapterOptions.docsUrl = docsUrl;
      return new OmpHarnessAdapter(adapterOptions);
    }
    if (config.kind === 'muse') {
      const adapterOptions: MuseHarnessAdapterOptions = { id: config.id, now };
      if (config.command) adapterOptions.command = config.command;
      if (config.env) adapterOptions.env = config.env;
      if (config.options) adapterOptions.options = config.options;
      if (docsUrl) adapterOptions.docsUrl = docsUrl;
      return new MuseHarnessAdapter(adapterOptions);
    }
    throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', `Unknown harness kind: ${config.kind}`);
  };
  const adapterFactory = options.adapterFactory ?? defaultFactory;

  const mergeBuiltinConfig = (builtin: BuiltinHarnessProvider, override: HarnessInstanceConfig | undefined): HarnessInstanceConfig => {
    const config: HarnessInstanceConfig = {
      id: builtin.id,
      kind: override?.kind ?? builtin.kind,
      label: override?.label ?? builtin.label,
      description: override?.description ?? builtin.description,
      command: override?.command ?? [...builtin.command],
      enabled: override?.enabled ?? builtin.enabled ?? true,
      order: override?.order ?? builtin.order,
    };
    const env = override?.env ?? builtin.env;
    if (env) config.env = env;
    if (override?.options) config.options = override.options;
    if (override?.models) config.models = override.models;
    if (override?.additionalModels) config.additionalModels = override.additionalModels;
    if (override?.disallowedTools) config.disallowedTools = override.disallowedTools;
    if (override?.instanceSettings) config.instanceSettings = override.instanceSettings;
    return config;
  };

  const buildEntries = async (): Promise<HarnessEntry[]> => {
    const raw = options.readSettings ? await Promise.resolve(options.readSettings()).catch(() => null) : null;
    const { valid, invalid } = parseInstanceConfigs(raw);
    const entries = new Map<string, HarnessEntry>();
    const configuredById = new Map(valid.map((config) => [config.id, config]));
    const buildAdapter = (config: HarnessInstanceConfig): HarnessAdapter => adapterFactory(config);
    for (const builtin of BUILTIN_HARNESS_PROVIDERS) {
      const override = configuredById.get(builtin.id);
      const config = mergeBuiltinConfig(builtin, override);
      let adapter: HarnessAdapter | null = null;
      let configurationError: HarnessError | undefined;
      if (builtin.requiresConfig && !override) {
        configurationError = new HarnessError(
          503,
          'HARNESS_UNAVAILABLE',
          `${builtin.label} requires a saved configuration before it can run`,
        );
      } else {
        try {
          adapter = buildAdapter(config);
        } catch (error) {
          configurationError = error instanceof HarnessError
            ? error
            : new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', error instanceof Error ? error.message : String(error));
        }
      }
      const entry: HarnessEntry = {
        id: builtin.id,
        kind: config.kind,
        label: config.label ?? builtin.label,
        source: 'builtin',
        enabled: config.enabled ?? true,
        config,
        adapter,
      };
      if (config.description) entry.description = config.description;
      const order = config.order ?? builtin.order;
      if (order !== undefined) entry.order = order;
      if (configurationError) entry.configurationError = configurationError;
      const docsUrl = builtin.docsUrl ?? adapter?.docsUrl;
      if (docsUrl) entry.docsUrl = docsUrl;
      entries.set(entry.id, entry);
    }
    for (const config of valid) {
      if (BUILTIN_PROVIDER_BY_ID.has(config.id)) continue;
      let adapter: HarnessAdapter | null = null;
      let configurationError: HarnessError | undefined;
      try {
        adapter = buildAdapter(config);
      } catch (error) {
        configurationError = error instanceof HarnessError
          ? error
          : new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', error instanceof Error ? error.message : String(error));
      }
      const entry: HarnessEntry = {
        id: config.id,
        kind: config.kind,
        label: config.label ?? config.id,
        source: 'config',
        enabled: config.enabled ?? true,
        config,
        adapter,
      };
      if (config.description) entry.description = config.description;
      if (config.order !== undefined) entry.order = config.order;
      if (configurationError) entry.configurationError = configurationError;
      if (adapter?.docsUrl) entry.docsUrl = adapter.docsUrl;
      entries.set(config.id, entry);
    }
    for (const invalidEntry of invalid) {
      if (entries.has(invalidEntry.id)) continue;
      entries.set(invalidEntry.id, {
        id: invalidEntry.id,
        kind: invalidEntry.kind,
        label: invalidEntry.label,
        source: 'config',
        enabled: false,
        config: { id: invalidEntry.id, kind: invalidEntry.kind },
        adapter: null,
        configurationError: invalidEntry.error,
      });
    }
    return [...entries.values()].sort((left, right) => {
      const leftOrder = left.order ?? Number.POSITIVE_INFINITY;
      const rightOrder = right.order ?? Number.POSITIVE_INFINITY;
      if (leftOrder !== rightOrder) return leftOrder - rightOrder;
      return left.id.localeCompare(right.id);
    });
  };

  const getEntry = async (harnessId: string): Promise<HarnessEntry> => {
    const entries = await buildEntries();
    const entry = entries.find((candidate) => candidate.id === harnessId);
    if (!entry) throw new HarnessError(404, 'HARNESS_NOT_FOUND', `Unknown harness: ${harnessId}`);
    return entry;
  };

  const cacheKey = (harnessId: string, directory?: string): string => `${harnessId}\u0000${directory ?? ''}`;

  const buildSnapshot = (entry: HarnessEntry, catalog: HarnessCatalog): HarnessSnapshot => {
    const snapshot: HarnessSnapshot = {
      id: entry.id,
      kind: entry.kind,
      label: entry.label,
      source: entry.source,
      status: 'ready',
      enabled: entry.enabled,
      capabilities: entry.adapter?.capabilities ?? EMPTY_HARNESS_CAPABILITIES,
      catalog,
      diagnosticAvailable: Boolean(entry.adapter?.getDiagnostic),
    };
    if (entry.config.command) snapshot.command = [...entry.config.command];
    if (entry.description) snapshot.description = entry.description;
    const docsUrl = entry.docsUrl ?? entry.adapter?.docsUrl;
    if (docsUrl) snapshot.docsUrl = docsUrl;
    if (entry.order !== undefined) snapshot.order = entry.order;
    const fields = entry.adapter?.instanceSettings;
    if (fields && fields.length > 0) {
      const secretPresent: Record<string, boolean> = {};
      for (const field of fields) {
        if (field.type === 'secret') secretPresent[field.key] = false;
      }
      snapshot.instanceSettings = {
        fields,
        values: entry.config.instanceSettings ?? {},
        secretPresent,
      };
    }
    return snapshot;
  };

  const runRefresh = (entry: HarnessEntry, directory: string | undefined, timeoutMs: number): Promise<RefreshResult> => {
    const key = cacheKey(entry.id, directory);
    const existing = pendingRefreshes.get(key);
    if (existing) return existing;
    const task = (async (): Promise<RefreshResult> => {
      if (!entry.enabled) {
        const error = new HarnessError(503, 'HARNESS_UNAVAILABLE', `Harness ${entry.id} is disabled`);
        const snapshot = buildErrorSnapshot(entry, error);
        cache.set(key, { snapshot, expiresAt: now() + cacheTtlMs });
        return { snapshot, error };
      }
      if (entry.configurationError) {
        const snapshot = buildErrorSnapshot(entry, entry.configurationError);
        cache.set(key, { snapshot, expiresAt: now() + cacheTtlMs });
        return { snapshot, error: entry.configurationError };
      }
      if (!entry.adapter) {
        const error = new HarnessError(503, 'HARNESS_UNAVAILABLE', `Harness ${entry.id} has no adapter`);
        const snapshot = buildErrorSnapshot(entry, error);
        cache.set(key, { snapshot, expiresAt: now() + cacheTtlMs });
        return { snapshot, error };
      }
      try {
        const request: HarnessCatalogRequest = { timeoutMs };
        if (directory) request.directory = directory;
        const fetched = await entry.adapter.fetchCatalog(request);
        const catalog = applyCatalogOptions(applyModelOverrides(fetched, entry.config), entry.config);
        const snapshot = buildSnapshot(entry, catalog);
        cache.set(key, { snapshot, expiresAt: now() + cacheTtlMs });
        return { snapshot };
      } catch (error) {
        const harnessError = error instanceof HarnessError
          ? error
          : new HarnessError(502, 'HARNESS_OPERATION_FAILED', error instanceof Error ? error.message : String(error));
        const snapshot = buildErrorSnapshot(entry, harnessError);
        cache.set(key, { snapshot, expiresAt: now() + cacheTtlMs });
        return { snapshot, error: harnessError };
      }
    })();
    pendingRefreshes.set(key, task);
    void task.finally(() => {
      if (pendingRefreshes.get(key) === task) pendingRefreshes.delete(key);
    });
    return task;
  };

  const waitForRefresh = async (entry: HarnessEntry, directory: string | undefined, waitMs: number, timeoutMs: number): Promise<HarnessSnapshot> => {
    const key = cacheKey(entry.id, directory);
    const cached = cache.get(key);
    if (cached && cached.expiresAt > now()) return cached.snapshot;
    const refresh = runRefresh(entry, directory, timeoutMs);
    if (waitMs <= 0) {
      void refresh;
      return cached?.snapshot ?? buildLoadingSnapshot(entry);
    }
    const timeout = new Promise<'timeout'>((resolve) => {
      const timer = setTimeout(() => resolve('timeout'), waitMs);
      timer.unref?.();
    });
    const result = await Promise.race([refresh.then((value) => value.snapshot), timeout]);
    if (result === 'timeout') return cached?.snapshot ?? buildLoadingSnapshot(entry);
    return result;
  };

  const listSnapshots = async (input: { directory?: string; waitMs?: number } = {}): Promise<HarnessSnapshot[]> => {
    const entries = await buildEntries();
    const waitMs = input.waitMs ?? DEFAULT_LIST_WAIT_MS;
    return Promise.all(entries.map((entry) => waitForRefresh(entry, input.directory, waitMs, DEFAULT_REFRESH_TIMEOUT_MS)));
  };

  const listResponse = async (input: { directory?: string; waitMs?: number } = {}): Promise<HarnessListResponse> => ({
    contractVersion: HARNESS_CONTRACT_VERSION,
    harnesses: await listSnapshots(input),
  });

  const getSnapshot = async (harnessId: string, input: { directory?: string; waitMs?: number } = {}): Promise<HarnessSnapshot> => {
    const entry = await getEntry(harnessId);
    return waitForRefresh(entry, input.directory, input.waitMs ?? DEFAULT_SNAPSHOT_WAIT_MS, DEFAULT_REFRESH_TIMEOUT_MS);
  };

  const refresh = async (harnessId: string, input: { directory?: string; timeoutMs?: number } = {}): Promise<HarnessSnapshot> => {
    const entry = await getEntry(harnessId);
    const key = cacheKey(entry.id, input.directory);
    pendingRefreshes.delete(key);
    const result = await runRefresh(entry, input.directory, input.timeoutMs ?? DEFAULT_REFRESH_TIMEOUT_MS);
    if (result.error) throw result.error;
    return result.snapshot;
  };

  const getCatalog = async (harnessId: string, input: { directory?: string; timeoutMs?: number } = {}): Promise<HarnessCatalog> => {
    const entry = await getEntry(harnessId);
    const snapshot = await waitForRefresh(entry, input.directory, input.timeoutMs ?? DEFAULT_SNAPSHOT_WAIT_MS, input.timeoutMs ?? DEFAULT_REFRESH_TIMEOUT_MS);
    if (snapshot.catalog) return snapshot.catalog;
    if (snapshot.error) {
      throw new HarnessError(
        snapshot.status === 'unavailable' ? 503 : 502,
        snapshot.error.code,
        snapshot.error.message,
        { diagnostic: snapshot.error.diagnostic },
      );
    }
    throw new HarnessError(502, 'HARNESS_OPERATION_FAILED', `Harness ${harnessId} returned no catalog`);
  };

  const getDiagnostic = async (harnessId: string, input: { directory?: string } = {}): Promise<HarnessDiagnostic> => {
    const entry = await getEntry(harnessId);
    if (!entry.adapter?.getDiagnostic) {
      throw new HarnessError(404, 'HARNESS_NOT_FOUND', `Harness ${harnessId} has no diagnostic provider`);
    }
    const context: HarnessDiagnosticContext = { harnessId };
    if (input.directory) context.directory = input.directory;
    return entry.adapter.getDiagnostic(context);
  };

  const resolveHarness = async (harnessId: string): Promise<ResolvedHarness> => {
    const entry = await getEntry(harnessId);
    if (entry.configurationError) throw entry.configurationError;
    if (!entry.adapter) throw new HarnessError(503, 'HARNESS_UNAVAILABLE', `Harness ${harnessId} is not available`);
    if (!entry.enabled) throw new HarnessError(503, 'HARNESS_UNAVAILABLE', `Harness ${harnessId} is disabled`);
    const resolved: ResolvedHarness = {
      id: entry.id,
      kind: entry.kind,
      label: entry.label,
      source: entry.source,
      enabled: entry.enabled,
      adapter: entry.adapter,
      config: entry.config,
    };
    if (entry.description) resolved.description = entry.description;
    const docsUrl = entry.docsUrl ?? entry.adapter.docsUrl;
    if (docsUrl) resolved.docsUrl = docsUrl;
    return resolved;
  };

  const dispose = async (): Promise<void> => {
    const entries = await buildEntries();
    await Promise.all(entries.map(async (entry) => entry.adapter?.dispose?.()));
    cache.clear();
    pendingRefreshes.clear();
  };

  return {
    listSnapshots,
    listResponse,
    getSnapshot,
    refresh,
    getCatalog,
    getDiagnostic,
    resolveHarness,
    dispose,
    _internal: { buildEntries, errorSnapshot: buildErrorSnapshot, loadingSnapshot: buildLoadingSnapshot, applyModelOverrides, applyCatalogOptions },
  };
}

export type HarnessRegistry = ReturnType<typeof createHarnessRegistry>;
