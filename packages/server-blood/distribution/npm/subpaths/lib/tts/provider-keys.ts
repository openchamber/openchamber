import { isString } from '../shared/object-guards.js';
import { binding } from '../../native.js';
import { readKeyCredentials, readLaunchEnvironment, readOpenCodeProviders } from '../opencode/auth.js';
import { hasProviderServerGrant, isProviderServerApproved, keyIdOf, speechServerOrigin } from './voice-keys.js';
import type { KeyProvider } from '../../../contracts/lib/tts/provider-keys.js';
export type { KeyProvider } from '../../../contracts/lib/tts/provider-keys.js';

const select = binding<(providers: KeyProvider[], choice: string | undefined, origin: string) => KeyProvider | null>('speech.select');
const normalized = (value: Parameters<typeof isString>[0]) => isString(value) ? value.trim() || undefined : undefined;
const warned = new Set<string>();
export async function readKeyProviders(): Promise<KeyProvider[]> {
  const providers = await readOpenCodeProviders();
  const credentials = await readKeyCredentials();
  const env = readLaunchEnvironment();
  const result: KeyProvider[] = [];
  for (const { id, name, integrationID, settings } of providers) {
    const stored = credentials[integrationID ?? id];
    const configured = id === 'opencode' && settings?.apiKey === 'public' ? undefined : normalized(settings?.apiKey);
    const variable = configured?.match(/^\{env:([^}]+)\}$/)?.[1]?.trim();
    const fallback = variable === undefined ? configured : normalized(env?.[variable]);
    const key = stored?.credentialID !== undefined ? stored.key : fallback ?? stored?.key;
    if (key === undefined) continue;
    if (!/^[\x21-\x7e]([\x20-\x7e]*[\x21-\x7e])?$/.test(key)) {
      if (!warned.has(id)) console.warn(`[voice] the key of provider ${id} would change in an HTTP header, so it is not offered`);
      warned.add(id);
      continue;
    }
    result.push({ id, name, origin: speechServerOrigin(normalized(settings?.baseURL)), key, credentialID: stored?.credentialID });
  }
  return result;
}
export async function describeKeyProviders(address: string | undefined) {
  const origin = speechServerOrigin(address);
  return (await readKeyProviders()).map(provider => ({ id: provider.id, name: provider.name, keyId: keyIdOf(provider.key),
    matches: origin !== null && origin === provider.origin, approved: origin !== null && isProviderServerApproved(provider, origin) }));
}
export async function resolveProviderKey(choice: string | undefined, address: string) {
  const origin = speechServerOrigin(address);
  if (choice === '' || !origin) return null;
  const providers = await readKeyProviders().catch(error => {
    console.warn('[voice] OpenCode providers are unreadable:', error instanceof Error ? error.message : error);
    return [];
  });
  const provider = select(providers, choice, origin);
  return provider && { provider, keyId: keyIdOf(provider.key), approvedKey: isProviderServerApproved(provider, origin) ? provider.key : undefined };
}
export async function approvedProviderKey(choice: string | undefined, address: string | undefined) {
  const origin = speechServerOrigin(address);
  if (!origin || choice === '' || !hasProviderServerGrant(origin, choice)) return undefined;
  return (await resolveProviderKey(choice, origin))?.approvedKey;
}
export async function findKeyProvider(id: string) { return (await readKeyProviders()).find(provider => provider.id === id); }
