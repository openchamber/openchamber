import { binding } from '../../../native.js';
import { readOpenCodeCredentials, type LegacyAuthFile } from '../../opencode/auth.js';
import { extensionQuotaProvider, extensionQuotaProviderEntries } from '../extension-registry.js';
import { QuotaRouteError } from '../route-error.js';
import { buildResult } from '../utils/index.js';
import type { ExtensionQuotaProvider } from '../../../../contracts/lib/quota/extension-registry.js';
import type * as Api from '../../../../contracts/lib/quota/providers/index.js';
import * as claude from './claude/index.js';
import * as cline from './cline-pass.js';
import * as codex from './codex.js';
import * as cursor from './cursor.js';
import * as deepinfra from './deepinfra.js';
import * as deepseek from './deepseek.js';
import * as exe from './exe-dev.js';
import * as hyper from './hyper.js';
import * as zai from './zai.js';
import * as zhipu from './zhipuai-coding-plan.js';
import * as kimi from './kimi.js';
import * as openrouter from './openrouter.js';
import * as nano from './nanogpt.js';
import * as copilot from './copilot.js';
import * as minimax from './minimax-coding-plan.js';
import * as minimaxCn from './minimax-cn-coding-plan.js';
import * as ollama from './ollama-cloud.js';
import * as wafer from './wafer.js';
import * as go from './opencode-go.js';
import * as opencode from './opencode.js';
import * as neuralwatt from './neuralwatt.js';
import * as kilo from './kilo.js';
import * as zenmux from './zenmux.js';
import * as xai from './xai.js';
import * as mistral from './mistral.js';

export { attachExtensionQuotaProvider, detachExtensionQuotaProvider } from '../extension-registry.js';
export { fetchQuota as fetchOpenaiQuota } from './openai.js';
type Provider = Pick<ExtensionQuotaProvider, 'providerId' | 'providerName' | 'fetchQuota' | 'isConfigured'>;
type Id = string | null;
type Entry = [Id, Provider];
const addon = { providerId: copilot.providerIdAddon, providerName: copilot.providerNameAddon,
  isConfigured: copilot.isConfigured, fetchQuota: copilot.fetchQuotaAddon };
const builtins: Provider[] = [claude, cline, codex, cursor, deepinfra, deepseek, exe, hyper, zai, zhipu, kimi,
  openrouter, nano, copilot, addon, minimax, minimaxCn, ollama, wafer, go, opencode, neuralwatt, kilo,
  { ...zenmux, isConfigured: () => zenmux.isConfigured() }, xai, mistral];
const registry = new Map(builtins.map(provider => [provider.providerId, provider]));
const entries = (): Entry[] => [...registry, ...extensionQuotaProviderEntries()];
function configured(provider: Provider, auth: LegacyAuthFile) {
  try { return provider.isConfigured(auth); }
  catch { return false; }
}
const providers = binding<{
  (entries: Entry[], page: true): ReturnType<typeof Api.listUsagePageProviders>;
  (entries: Entry[], page: false, test: typeof configured, auth: LegacyAuthFile): Id[];
}>('quota.providers');
export const listUsagePageProviders = () => providers(entries(), true);
export async function listConfiguredQuotaProviders() {
  const auth = await readOpenCodeCredentials();
  return providers(entries(), false, configured, auth);
}
type Reading = ReturnType<typeof Api.fetchQuotaForProvider>;
const pending = new Map<Id, Reading>();
async function read(providerId: Id): Reading {
  const provider = registry.get(String(providerId)) ?? extensionQuotaProvider(providerId);
  if (!provider) return buildResult({ providerId, providerName: providerId, ok: false, configured: false, error: 'Unsupported provider' });
  try { return await provider.fetchQuota(); }
  catch (error) {
    if (error instanceof QuotaRouteError) throw error;
    return buildResult({ providerId: provider.providerId, providerName: provider.providerName, ok: false, configured: true,
      error: error instanceof Error ? error.message : 'Request failed' });
  }
}
export function fetchQuotaForProvider(id: Id): Reading {
  if (id === claude.providerId) return read(id);
  const held = pending.get(id);
  if (held) return held;
  const request = read(id).finally(() => { if (pending.get(id) === request) pending.delete(id); });
  pending.set(id, request);
  return request;
}
