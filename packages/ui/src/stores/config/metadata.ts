import { type ModelMetadata } from '@/types';
import { type ProviderModel, type ProviderWithModelList, type ConfigSlice } from './types';
import { modelVariantNames } from '@/lib/modelVariants';
import { normalizeOptionalString } from './selectionResolution';
import { findCatalogModel } from '@/lib/opencode/model';
import { fetchBypassingRuntimeBridge, runtimeFetch } from '@/lib/runtime-fetch';
import { markStartupTrace, measureStartupTrace } from '@/lib/startupTrace';
import { captureConfigRuntimeContext, isConfigRuntimeContextCurrent } from './runtime';
import { isRecord } from '@/lib/utils';

const MODELS_DEV_API_URL = "https://models.dev/api.json";
const MODELS_DEV_PROXY_URL = "/api/openchamber/models-metadata";

const PARTIAL_CATALOG_MARK = '*partial*';
const MAX_SELECTION_QUERY_CHARS = 6_000;

type MetadataMap = ReadonlyMap<string, ModelMetadata>;
type Coverage = { providers: ReadonlySet<string>; models: ReadonlySet<string> };

const partialCoverage = new WeakMap<MetadataMap, Coverage>();

const normalizeProviderId = (value: string) => value?.toLowerCase?.() ?? '';

interface ModelsDevModelEntry {
    id?: string;
    name?: string;
    tool_call?: boolean;
    reasoning?: boolean;
    temperature?: boolean;
    attachment?: boolean;
    structured_output?: boolean;
    modalities?: {
        input?: string[];
        output?: string[];
    };
    cost?: {
        input?: number;
        output?: number;
        cache_read?: number;
        cache_write?: number;
    };
    limit?: {
        context?: number;
        output?: number;
    };
    knowledge?: string;
    release_date?: string;
    last_updated?: string;
}

interface ModelsDevProviderEntry {
    id?: string;
    models?: Record<string, ModelsDevModelEntry | undefined>;
}

const isStringArray = (value: unknown): value is string[] =>
    Array.isArray(value) && value.every((item) => typeof item === "string");

const isModelsDevModelEntry = (value: unknown): value is ModelsDevModelEntry => {
    if (!isRecord(value)) {
        return false;
    }
    const candidate = value as ModelsDevModelEntry;
    if (candidate.modalities) {
        const { input, output } = candidate.modalities;
        if (input && !isStringArray(input)) {
            return false;
        }
        if (output && !isStringArray(output)) {
            return false;
        }
    }
    return true;
};

const isModelsDevProviderEntry = (value: unknown): value is ModelsDevProviderEntry => {
    if (!isRecord(value)) {
        return false;
    }
    const candidate = value as ModelsDevProviderEntry;
    return candidate.models === undefined || isRecord(candidate.models);
};

const buildModelMetadataKey = (providerId: string, modelId: string) => {
    const normalizedProvider = normalizeProviderId(providerId);
    if (!normalizedProvider || !modelId) {
        return '';
    }
    return `${normalizedProvider}/${modelId}`;
};

const runtimeModelReleaseDate = (released: number | undefined): string | undefined => {
    if (released === undefined || !Number.isFinite(released) || released <= 0) return undefined;
    const date = new Date(released);
    if (!Number.isFinite(date.getTime())) return undefined;
    const iso = date.toISOString();
    return /^\d{4}-/.test(iso) ? iso.slice(0, 10) : undefined;
};

const deriveModelMetadata = (providerId: string, model: ProviderModel): ModelMetadata => {
    const baseCost = model.cost.find((entry) => !entry.tier);
    const hasReasoningSignal = modelVariantNames(model).length > 0
        || model.compatibility?.reasoningField !== undefined
        || model.compatibility?.requireReasoning === true;
    const releaseDate = runtimeModelReleaseDate(model.time?.released);
    const metadata: ModelMetadata = {
        id: model.modelID,
        providerId,
        name: model.name,
        tool_call: model.capabilities.tools,
        attachment: model.capabilities.input.includes('image'),
        ...(hasReasoningSignal ? { reasoning: true } : {}),
        modalities: {
            input: model.capabilities.input,
            output: model.capabilities.output,
        },
        cost: baseCost ? {
            input: baseCost.input,
            output: baseCost.output,
            cache_read: baseCost.cache.read,
            cache_write: baseCost.cache.write,
        } : undefined,
        limit: { context: model.limit.context, output: model.limit.output },
    };
    if (releaseDate) metadata.release_date = releaseDate;
    return metadata;
};

const soleEntries = new WeakMap<ReadonlyMap<string, ModelMetadata>, ReadonlyMap<string, ModelMetadata | null>>();

const soleEntryByModelId = (metadata: ReadonlyMap<string, ModelMetadata>): ReadonlyMap<string, ModelMetadata | null> => {
    const known = soleEntries.get(metadata);
    if (known) return known;
    const byModelId = new Map<string, ModelMetadata | null>();
    for (const [key, entry] of metadata) {
        const separator = key.indexOf('/');
        if (separator < 0) continue;
        const modelId = key.slice(separator + 1);
        byModelId.set(modelId, byModelId.has(modelId) ? null : entry);
    }
    soleEntries.set(metadata, byModelId);
    return byModelId;
};

const positiveLimitNumber = (value: number | undefined | null): number | undefined => (
    value != null && Number.isFinite(value) && value > 0 ? value : undefined
);

type ModelLimitFallback = { context?: number; output?: number };
type ModelLimitCounts = { context: Map<number, number>; output: Map<number, number> };

const limitIndexByMetadata = new WeakMap<MetadataMap, Map<string, ModelLimitFallback>>();

const metadataEntryModelId = (key: string): string => {
    const separator = key.indexOf('/');
    return separator >= 0 ? key.slice(separator + 1) : key;
};

const metadataModelIdCandidates = (modelId: string | undefined): string[] => {
    if (!modelId) return [];
    const candidates: string[] = [];
    const add = (value: string) => {
        const trimmed = value.trim();
        if (trimmed && !candidates.includes(trimmed)) candidates.push(trimmed);
    };
    add(modelId);
    const slash = modelId.lastIndexOf('/');
    if (slash >= 0) add(modelId.slice(slash + 1));
    for (const candidate of [...candidates]) {
        const hyphenated = candidate.replaceAll('.', '-');
        if (hyphenated !== candidate) add(hyphenated);
    }
    return candidates;
};

const incrementLimitCount = (counts: Map<number, number>, value: number | undefined) => {
    if (value === undefined) return;
    counts.set(value, (counts.get(value) ?? 0) + 1);
};

const pickConsensusLimit = (counts: Map<number, number>): number | undefined => {
    let best: number | undefined;
    let bestCount = -1;
    for (const [value, count] of counts) {
        if (count > bestCount || (count === bestCount && (best === undefined || value > best))) {
            best = value;
            bestCount = count;
        }
    }
    return best;
};

const buildLimitFallbackIndex = (metadata: MetadataMap): Map<string, ModelLimitFallback> => {
    const raw = new Map<string, ModelLimitCounts>();
    for (const [key, entry] of metadata) {
        const ids = new Set<string>();
        const keyModelId = metadataEntryModelId(key);
        if (keyModelId) ids.add(keyModelId);
        if (entry.id) ids.add(entry.id);
        if (ids.size === 0) continue;
        const context = positiveLimitNumber(entry.limit?.context);
        const output = positiveLimitNumber(entry.limit?.output);
        if (context === undefined && output === undefined) continue;
        for (const id of ids) {
            let counts = raw.get(id);
            if (!counts) {
                counts = { context: new Map(), output: new Map() };
                raw.set(id, counts);
            }
            incrementLimitCount(counts.context, context);
            incrementLimitCount(counts.output, output);
        }
    }
    const index = new Map<string, ModelLimitFallback>();
    for (const [id, counts] of raw) {
        const entry: ModelLimitFallback = {};
        const context = pickConsensusLimit(counts.context);
        const output = pickConsensusLimit(counts.output);
        if (context !== undefined) entry.context = context;
        if (output !== undefined) entry.output = output;
        if (entry.context !== undefined || entry.output !== undefined) index.set(id, entry);
    }
    return index;
};

const findModelLimitFallback = (
    metadata: MetadataMap,
    ...modelIds: Array<string | undefined>
): ModelLimitFallback | undefined => {
    let index = limitIndexByMetadata.get(metadata);
    if (!index) {
        index = buildLimitFallbackIndex(metadata);
        limitIndexByMetadata.set(metadata, index);
    }
    for (const modelId of modelIds) {
        for (const candidate of metadataModelIdCandidates(modelId)) {
            const found = index.get(candidate);
            if (found) return found;
        }
    }
    return undefined;
};

const findDescriptiveMetadata = (
    metadata: ReadonlyMap<string, ModelMetadata>,
    model: ProviderModel,
    providerCanonical: string | undefined,
): ModelMetadata | undefined => {
    if (!model.modelID) return undefined;
    const canonical = normalizeOptionalString(model.canonical)
        ?? normalizeOptionalString(providerCanonical);
    if (canonical) {
        return metadata.get(buildModelMetadataKey(canonical, model.modelID));
    }
    return soleEntryByModelId(metadata).get(model.modelID) ?? undefined;
};

export const resolveModelMetadata = (
    modelsMetadata: ReadonlyMap<string, ModelMetadata>,
    providers: readonly ProviderWithModelList[],
    providerId: string,
    modelId: string,
): ModelMetadata | undefined => {
    const key = buildModelMetadataKey(providerId, modelId);
    if (!key) {
        return undefined;
    }
    const cached = modelsMetadata.get(key);
    const provider = providers.find((p) => p.id === providerId);
    const model = findCatalogModel(provider?.models, modelId);

    if (cached) {
        if (!model) return cached;
        const liveContext = positiveLimitNumber(model.limit?.context);
        const liveOutput = positiveLimitNumber(model.limit?.output);
        const releaseDate = runtimeModelReleaseDate(model.time?.released);
        if (liveContext === undefined && liveOutput === undefined && !releaseDate) return cached;
        const metadata: ModelMetadata = { ...cached };
        if (liveContext !== undefined || liveOutput !== undefined) {
            const context = liveContext ?? positiveLimitNumber(cached.limit?.context);
            const output = liveOutput ?? positiveLimitNumber(cached.limit?.output);
            const limit: NonNullable<ModelMetadata['limit']> = { ...cached.limit };
            if (context !== undefined) limit.context = context;
            if (output !== undefined) limit.output = output;
            metadata.limit = limit;
        }
        if (releaseDate) metadata.release_date = releaseDate;
        return metadata;
    }

    if (!model) {
        const coverage = partialCoverage.get(modelsMetadata);
        if (coverage && !coverage.providers.has(normalizeProviderId(providerId))) requestWholeCatalog?.();
        return undefined;
    }
    const derived = deriveModelMetadata(providerId, model);
    const descriptive = findDescriptiveMetadata(modelsMetadata, model, provider?.canonical);
    const fallbackLimits = findModelLimitFallback(modelsMetadata, model.modelID, model.id);
    const context = positiveLimitNumber(derived.limit?.context)
        ?? positiveLimitNumber(descriptive?.limit?.context)
        ?? fallbackLimits?.context;
    const output = positiveLimitNumber(derived.limit?.output)
        ?? positiveLimitNumber(descriptive?.limit?.output)
        ?? fallbackLimits?.output;
    const supplemented: ModelMetadata = { ...derived };
    if (context !== undefined || output !== undefined) {
        supplemented.limit = {
            context: context ?? positiveLimitNumber(derived.limit?.context) ?? 0,
            output: output ?? positiveLimitNumber(derived.limit?.output) ?? 0,
        };
    }
    if (!descriptive) return supplemented;
    const knowledge = normalizeOptionalString(descriptive.knowledge);
    if (knowledge) supplemented.knowledge = knowledge;
    if (!supplemented.release_date) {
        const releaseDate = normalizeOptionalString(descriptive.release_date);
        if (releaseDate) supplemented.release_date = releaseDate;
    }
    const lastUpdated = normalizeOptionalString(descriptive.last_updated);
    if (lastUpdated) supplemented.last_updated = lastUpdated;
    return supplemented;
};

const transformModelsDevResponse = (payload: unknown): Map<string, ModelMetadata> => {
    const metadataMap = new Map<string, ModelMetadata>();

    if (!isRecord(payload)) {
        return metadataMap;
    }

    for (const [providerKey, providerValue] of Object.entries(payload)) {
        if (!isModelsDevProviderEntry(providerValue)) {
            continue;
        }

        const providerId = typeof providerValue.id === 'string' && providerValue.id.length > 0 ? providerValue.id : providerKey;
        const models = providerValue.models;
        if (!models || !isRecord(models)) {
            continue;
        }

        for (const [modelKey, modelValue] of Object.entries(models)) {
            if (!isModelsDevModelEntry(modelValue)) {
                continue;
            }

            const resolvedModelId =
                typeof modelKey === 'string' && modelKey.length > 0
                    ? modelKey
                    : modelValue.id;

            if (!resolvedModelId || typeof resolvedModelId !== 'string' || resolvedModelId.length === 0) {
                continue;
            }

            const metadata: ModelMetadata = {
                id: typeof modelValue.id === 'string' && modelValue.id.length > 0 ? modelValue.id : resolvedModelId,
                providerId,
                name: typeof modelValue.name === 'string' ? modelValue.name : undefined,
                tool_call: typeof modelValue.tool_call === 'boolean' ? modelValue.tool_call : undefined,
                reasoning: typeof modelValue.reasoning === 'boolean' ? modelValue.reasoning : undefined,
                temperature: typeof modelValue.temperature === 'boolean' ? modelValue.temperature : undefined,
                attachment: typeof modelValue.attachment === 'boolean' ? modelValue.attachment : undefined,
                structured_output:
                    typeof modelValue.structured_output === 'boolean' ? modelValue.structured_output : undefined,
                modalities: modelValue.modalities
                    ? {
                          input: isStringArray(modelValue.modalities.input) ? modelValue.modalities.input : undefined,
                          output: isStringArray(modelValue.modalities.output) ? modelValue.modalities.output : undefined,
                      }
                    : undefined,
                cost: modelValue.cost,
                limit: modelValue.limit,
                knowledge: typeof modelValue.knowledge === 'string' ? modelValue.knowledge : undefined,
                release_date: typeof modelValue.release_date === 'string' ? modelValue.release_date : undefined,
                last_updated: typeof modelValue.last_updated === 'string' ? modelValue.last_updated : undefined,
            };

            const key = buildModelMetadataKey(providerId, resolvedModelId);
            if (key) {
                metadataMap.set(key, metadata);
            }
        }
    }

    return metadataMap;
};

type MissingMetadata = { providers: string[]; models: string[] };

const missingMetadata = (metadata: MetadataMap, providers: readonly ProviderWithModelList[]): MissingMetadata | null => {
    const coverage = partialCoverage.get(metadata);
    if (metadata.size > 0 && !coverage) return null;
    const providerIds = new Set(providers.map((provider) => normalizeProviderId(provider.id)));
    const missingProviders = [...providerIds].filter((id) => id && !coverage?.providers.has(id));
    if (missingProviders.length > 0) return { providers: missingProviders.sort(), models: [] };
    const models = new Set<string>();
    for (const provider of providers) {
        for (const model of provider.models) {
            if (!model.modelID || coverage?.models.has(model.modelID)) continue;
            if (!metadata.has(buildModelMetadataKey(provider.id, model.id))) models.add(model.modelID);
        }
    }
    return models.size > 0 ? { providers: [], models: [...models].sort() } : null;
};

const selectionQuery = ({ providers, models }: MissingMetadata): string => {
    const query = new URLSearchParams([
        ...providers.map((id): [string, string] => ['provider', id]),
        ...models.map((id): [string, string] => ['model', id]),
    ]).toString();
    return query.length > MAX_SELECTION_QUERY_CHARS ? '' : query;
};

const mergeSelection = (current: MetadataMap, received: Map<string, ModelMetadata>, missing: MissingMetadata): Map<string, ModelMetadata> => {
    if (!partialCoverage.has(received)) return received;
    const merged = new Map([...current, ...received]);
    const coverage = partialCoverage.get(current);
    partialCoverage.set(merged, {
        providers: new Set([...(coverage?.providers ?? []), ...missing.providers]),
        models: new Set([...(coverage?.models ?? []), ...missing.models]),
    });
    return merged;
};

const fetchModelsDevMetadata = async (query: string): Promise<Map<string, ModelMetadata>> => {
    if (typeof fetch !== 'function') {
        return new Map();
    }

    const sources = [query ? `${MODELS_DEV_PROXY_URL}?${query}` : MODELS_DEV_PROXY_URL, MODELS_DEV_API_URL];

    for (const source of sources) {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
        const timeout = controller ? setTimeout(() => controller.abort(), 8000) : undefined;

        try {
            const isAbsoluteUrl = /^https?:\/\//i.test(source);
            const requestInit: RequestInit = {
                signal: controller?.signal,
                headers: {
                    Accept: 'application/json',
                },
                cache: 'no-cache',
            };

            if (isAbsoluteUrl) {
                requestInit.mode = 'cors';
            } else {
                requestInit.credentials = 'same-origin';
            }

            const response = isAbsoluteUrl
                ? await fetchBypassingRuntimeBridge(source, requestInit)
                : await runtimeFetch(source, requestInit);

            if (!response.ok) {
                throw new Error(`Metadata request to ${source} returned status ${response.status}`);
            }

            const data = await response.json();
            const metadata = transformModelsDevResponse(data);
            if (isRecord(data) && data[PARTIAL_CATALOG_MARK] === true) partialCoverage.set(metadata, { providers: new Set(), models: new Set() });
            return metadata;
        } catch (error: unknown) {
            if ((error as Error)?.name === 'AbortError') {
                console.warn(`Model metadata request aborted (${source})`);
            } else {
                console.warn(`Failed to fetch model metadata from ${source}:`, error);
            }
        } finally {
            if (timeout) {
                clearTimeout(timeout);
            }
        }
    }

    return new Map();
};

let modelsMetadataRun: symbol | null = null;
let requestWholeCatalog: (() => void) | null = null;

const MODELS_METADATA_IDLE_TIMEOUT_MS = 3_000;

const whenIdle = (): Promise<void> => new Promise((resolve) => {
    if (typeof window === 'undefined') {
        resolve();
        return;
    }
    // external: https://developer.mozilla.org/en-US/docs/Web/API/Window/requestIdleCallback#browser_compatibility Safari and iOS need the timer fallback.
    if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(() => resolve(), { timeout: MODELS_METADATA_IDLE_TIMEOUT_MS });
    } else {
        window.setTimeout(resolve, 1_000);
    }
});

export const ensureModelsMetadataFetch = (
    getModelsMetadata: () => Map<string, ModelMetadata>,
    getProviders: () => readonly ProviderWithModelList[],
    setModelsMetadata: (metadata: Map<string, ModelMetadata>) => void,
) => {
    const runtimeContext = captureConfigRuntimeContext();
    const isCurrent = () => isConfigRuntimeContextCurrent(runtimeContext);
    let wantsWholeCatalog = false;

    const nextQuery = (): { query: string; missing: MissingMetadata } | null => {
        if (wantsWholeCatalog) return { query: '', missing: { providers: [], models: [] } };
        const missing = missingMetadata(getModelsMetadata(), getProviders());
        return missing && { query: selectionQuery(missing), missing };
    };

    const start = () => {
        if (modelsMetadataRun || !nextQuery()) return;
        markStartupTrace('modelsMetadata:queued');
        let failed = false;
        const run = Symbol('models metadata');
        modelsMetadataRun = run;
        void (async () => {
            await whenIdle();
            for (let next = nextQuery(); next && isCurrent() && modelsMetadataRun === run; next = nextQuery()) {
                const { query, missing } = next;
                const received = await measureStartupTrace('modelsMetadata', () => fetchModelsDevMetadata(query));
                if (modelsMetadataRun !== run || !isCurrent()) return;
                failed = received.size === 0 && !partialCoverage.has(received);
                if (failed) return;
                const metadata = mergeSelection(getModelsMetadata(), received, missing);
                if (!partialCoverage.has(metadata)) wantsWholeCatalog = false;
                markStartupTrace('modelsMetadata:set', { entries: metadata.size });
                setModelsMetadata(metadata);
            }
        })().catch(() => { failed = true; }).finally(() => {
            if (modelsMetadataRun !== run) return;
            modelsMetadataRun = null;
            if (!failed && isCurrent()) start();
        });
    };

    requestWholeCatalog = () => {
        if (wantsWholeCatalog || !isCurrent()) return;
        wantsWholeCatalog = true;
        void Promise.resolve().then(start);
    };
    start();
};

export const createMetadataActions: ConfigSlice<'invalidateModelMetadataCache'> = (set) => ({
    invalidateModelMetadataCache: () => {
        modelsMetadataRun = null;
        set({ modelsMetadata: new Map<string, ModelMetadata>() });
    },
});

export const resetModelsMetadataRequest = (): void => {
    modelsMetadataRun = null;
    requestWholeCatalog = null;
};
