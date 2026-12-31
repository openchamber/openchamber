import { z } from 'zod';
import { normalize, request } from '../../../quota-reader.js';
import { fetchWithOutboundProxy } from '../../outbound-proxy.js';
import { buildResult } from '../utils/index.js';
import { readManagedCredential } from '../credentials/providers.js';
import type { ExeDevCredential } from '../credentials/contracts.js';

export const providerId = 'exe-dev';
export const providerName = 'exe.dev';
export const isConfigured = () => Boolean(readManagedCredential(providerId));
export const parseExeDevUsage = z.unknown().transform(data =>
  normalize(providerId, providerName, { status: 200, body: JSON.stringify(data) }).usage?.windows ?? null).parse;
export async function fetchExeDevUsage(credential: ExeDevCredential, fetchImpl = fetchWithOutboundProxy) {
  const response = await fetchImpl('https://exe.dev/exec', request(providerId, credential.usageToken, credential));
  const body = response.ok ? JSON.stringify(await response.json().catch(() => null)) : undefined;
  const result = normalize(providerId, providerName, { status: response.status, body });
  if (!result.usage) throw new Error(result.error);
  return result.usage.windows;
}
export async function fetchQuota() {
  const credential = readManagedCredential(providerId);
  if (!credential) return normalize(providerId, providerName);
  try {
    const windows = await fetchExeDevUsage(credential);
    return buildResult({ providerId, providerName, configured: true, ok: true, usage: { windows } });
  } catch (error) {
    return buildResult({ providerId, providerName, configured: true, ok: false,
      error: error instanceof Error ? error.message : 'Request failed' });
  }
}
