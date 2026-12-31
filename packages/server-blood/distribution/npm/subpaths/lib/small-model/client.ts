import os from 'node:os';
import { basename, join, resolve } from 'node:path';
import { OpenCode, type ModelInfo } from '@opencode/client';
import type { AcceptedOpenCodeClient as OpenCodeClient } from '../openchamber-sessions/opencode-client-contract.js';
import { binding } from '../../native.js';
import { asNonEmptyString } from '../shared/guards.js';
import { fetchWithRequestTimeout } from '../shared/request-timeout.js';
import { parseModelSelection } from '../opencode/config-v2.js';
import { MANAGED_CONFIG_FILE_NAME } from '../opencode/instance-dir.js';
import { readLocationCatalog, waitForLocationPlugins } from '../opencode/location-plugins.js';
import { readTitleModel } from './title-model.js';
import type { OpenCodeRuntimeProviders, SmallModelRef, getTrustRefusal as Trust, findModelInfo as Find } from '../../../contracts/lib/small-model/client.js';
export type { OpenCodeRuntimeProviders, SmallModelRef } from '../../../contracts/lib/small-model/client.js';

type Cache = { key: string; at: number; models: ModelInfo[] };
let connection: OpenCodeRuntimeProviders | null = null;
let cache: Cache | null = null;
const cached = binding<(entry: Cache | null, key: string, now?: number) => ModelInfo[] | null>('small.cache');
export const getTrustRefusal = binding<typeof Trust>('small.trust');
export const findModelInfo = binding<typeof Find>('small.findModel');

export function configureOpenCodeRuntimeProviders(next: OpenCodeRuntimeProviders | null) {
  connection = next ?? null;
}

export function resetOpenCodeRuntimeProviders() {
  cache = null;
}

export function getSmallModelClient(directory?: string | null, request?: { signal?: AbortSignal; timeoutMs?: number }) {
  if (!connection) return null;
  let baseUrl;
  try {
    baseUrl = connection.buildOpenCodeUrl('', '').replace(/\/+$/, '');
  } catch {
    return null;
  }
  const { getDefaultDirectory } = connection;
  const requested = typeof directory === 'string' ? directory.trim() : '';
  return OpenCode.make({
    baseUrl, headers: { ...connection.getOpenCodeAuthHeaders() },
    async fetch(input, init) {
      const location = requested || await getDefaultDirectory?.();
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      if (location) headers.set('x-opencode-directory', encodeURIComponent(location));
      const signal = request?.signal && init?.signal
        ? AbortSignal.any([request.signal, init.signal]) : request?.signal ?? init?.signal;
      signal?.throwIfAborted();
      const response = await fetchWithRequestTimeout(globalThis.fetch, input, { ...init, headers, ...(signal ? { signal } : {}) }, request?.timeoutMs);
      if (response.status === 403) {
        const detail: unknown = await response.clone().json().catch(() => null);
        const refusal = getTrustRefusal(detail);
        const dir = asNonEmptyString(refusal?.directory);
        if (dir && refusal === detail && refusal) {
          throw Object.assign(new Error(`OpenCode is paused for ${dir}. Open the folder in OpenChamber and trust its configuration before trying again.`),
            { code: refusal.code, statusCode: 403, directory: dir });
        }
      }
      return response;
    },
  });
}

function recover(error: unknown, selection?: string) {
  const refusal = getTrustRefusal(error);
  if (refusal) throw refusal;
  if (selection === 'configured-only') throw error;
}

export async function listModelInfos(client: OpenCodeClient, directory?: string | null, selection?: 'configured-only' | 'explicit-only') {
  const key = typeof directory === 'string' ? directory : '';
  const hit = cached(cache, key, Date.now());
  if (hit) return hit;
  try {
    await waitForLocationPlugins(client);
    const models = (await client.model.list())?.data;
    if (!Array.isArray(models)) return [];
    if (models.length) cache = { key, models, at: Date.now() };
    return models;
  } catch (error) {
    recover(error, selection);
    return cached(cache, key) ?? [];
  }
}

export async function listProviderInfos(client: OpenCodeClient) {
  try {
    await waitForLocationPlugins(client);
    const providers = (await client.provider.list())?.data;
    return Array.isArray(providers) ? providers : [];
  } catch (error) {
    recover(error);
    return [];
  }
}

export async function getDefaultModelInfo(client: OpenCodeClient) {
  try {
    const result = await client.model.default();
    const model = result?.data ?? result;
    return model && typeof model === 'object' && 'id' in model && typeof model.id === 'string' ? model : null;
  } catch (error) {
    recover(error);
    return null;
  }
}

export async function getConfiguredSmallModelRef(client: OpenCodeClient, selection?: 'configured-only'): Promise<SmallModelRef | null> {
  try {
    const { model } = (await client.agent.get({ agentID: 'title' })).data;
    if (!model) return null;
    const override = readTitleModel();
    if (override?.providerID === model.providerID && override.modelID === model.id) {
      for (const entry of (await client.config.get()).toReversed()) {
        if (entry.type !== 'document' || (entry.path && basename(entry.path) === MANAGED_CONFIG_FILE_NAME)) continue;
        const chosen = parseModelSelection(entry.info.agents?.title?.model);
        if (chosen) return chosen;
      }
      return null;
    }
    const variant = asNonEmptyString(model.variant);
    return { providerID: model.providerID, modelID: model.id, ...(variant ? { variant } : {}) };
  } catch (error) {
    recover(error, selection);
    return null;
  }
}

export async function isModelMissingFromGlobalCatalog(directory: string, providerID: unknown, modelID: unknown, signal?: AbortSignal) {
  const global = join(process.env.XDG_CONFIG_HOME || join(os.homedir(), '.config'), 'opencode');
  if (resolve(global) === resolve(directory)) return false;
  const client = getSmallModelClient(global);
  if (!client) return false;
  try {
    if (!await waitForLocationPlugins(client, signal)) return false;
    const models = (await client.model.list(undefined, signal ? { signal } : undefined))?.data;
    return Array.isArray(models) && models.length > 0 && !findModelInfo(models, providerID, modelID);
  } catch {
    return false;
  }
}

export async function readOpenCodeCatalog(directory: string | null) {
  const client = getSmallModelClient(directory);
  if (!client) throw new Error('OpenCode on this computer is not running');
  const [models, providers] = await readLocationCatalog(client);
  if (!Array.isArray(providers?.data) || !Array.isArray(models?.data)) throw new Error('OpenCode answered no provider list');
  return { providers: providers.data, models: models.data };
}
