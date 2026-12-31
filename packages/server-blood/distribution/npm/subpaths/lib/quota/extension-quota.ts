import { randomUUID } from 'node:crypto';
import {
  QUOTA_PROVIDER_IDLE_MS, QUOTA_PROVIDER_PATH, QUOTA_PROVIDER_RESPONSE_MAX,
  QUOTA_PROVIDER_TIMEOUT_MS, QUOTA_PROVIDER_WIRE_VERSION, isGuestApproved,
  requestedGuestCapabilities, serviceProvides, type QuotaProviderUsage,
} from '@openchamber/sdk';
import { quotaProviderSchemasV1 as schemas } from '@openchamber/sdk/schemas';
import { binding } from '../../native.js';
import { hasProperties } from '../shared/object-guards.js';
import { proxyGuestServiceRequest } from '../guests/service.js';
import { readOpenCodeCredentials } from '../opencode/auth.js';
import { extensionProviderId } from '../source-control/provider-id.js';
import { QuotaRouteError } from './route-error.js';
import { buildResult, toUsageWindow } from './utils/formatters.js';
import type * as Api from '../../../contracts/lib/quota/extension-quota.js';
import type { ProviderUsage } from '../../../contracts/lib/quota/utils/contracts.js';

type Guest = Parameters<typeof Api.isQuotaGuest>[0];
type Auth = Parameters<typeof Api.pickCredentials>[0];
const approved = binding<(guest: Guest, service: typeof serviceProvides, requested: typeof requestedGuestCapabilities,
  allowed: typeof isGuestApproved, id: typeof extensionProviderId) => boolean>('quota.approved');
export function isQuotaGuest(guest: Guest): guest is Api.QuotaGuest {
  return approved(guest, serviceProvides, requestedGuestCapabilities, isGuestApproved, extensionProviderId);
}
const pick = binding<{
  (auth: Auth, ids: string[], probe: true): boolean;
  (auth: Auth, ids: string[]): ReturnType<typeof Api.pickCredentials>;
}>('quota.pick');
export const pickCredentials: typeof Api.pickCredentials = (auth, ids) => pick(auth, ids);
const usage = binding<(wire: QuotaProviderUsage | null, format: typeof toUsageWindow) => ProviderUsage | null>('quota.wire');
const detail = <T>(error: T) => hasProperties(error) ? error.message ?? error : error;
export function createExtensionQuotaProvider({
  guest, contribution, currentGuest, reconcile, persistPath, proxy = proxyGuestServiceRequest,
  readCredentials = readOpenCodeCredentials, createId = () => randomUUID(), warn = (...args) => console.warn(...args),
}: Api.ExtensionQuotaProviderDependencies) {
  const providerId = extensionProviderId(guest.id);
  const providerName = guest.name;
  const ids = contribution.providers;
  const failure = (error: string, configured = true) => buildResult({ providerId, providerName, configured, ok: false, error });
  const fetchQuota = async () => {
    const auth = await readCredentials();
    let active;
    try {
      const current = await currentGuest(guest.id);
      if (!isQuotaGuest(current)) {
        void Promise.resolve().then(reconcile).catch(error =>
          warn('[quota] Failed to withdraw an extension usage provider:', detail(error)));
        return failure(`${providerName} could not answer: the extension may no longer report usage`);
      }
      active = current;
    } catch (error) {
      return failure(`${providerName} could not answer: the extension catalog could not be read: ${detail(error)}`);
    }
    const credentials = pickCredentials(auth, active.quota.providers);
    if (active.quota.providers.length && !Object.keys(credentials).length) return failure('Not configured', false);
    let response;
    try {
      response = await proxy({
        guestId: guest.id, guestName: guest.name, packageRoot: guest.packageRoot, service: guest.service,
        granted: active.capabilityGrants, persistPath, method: 'POST', path: QUOTA_PROVIDER_PATH,
        body: JSON.stringify({ v: QUOTA_PROVIDER_WIRE_VERSION, requestId: createId(), method: 'usage.read',
          provider: providerId, input: { credentials } }),
        timeoutMs: QUOTA_PROVIDER_TIMEOUT_MS, responseMax: QUOTA_PROVIDER_RESPONSE_MAX, idleStopMs: QUOTA_PROVIDER_IDLE_MS,
      });
    } catch (error) {
      const code = hasProperties(error) ? error.code : null;
      return failure(`${providerName} could not answer (${code ?? 'error'}): ${detail(error)}`);
    }
    const malformed = (reason: string) => new QuotaRouteError(502, 'MALFORMED_PROVIDER_RESPONSE',
      `${providerName} answered something OpenChamber cannot use: ${reason}`);
    if (response.status !== 200) throw malformed(`HTTP ${response.status}`);
    let envelope;
    try { envelope = schemas.envelope.safeParse(JSON.parse(response.body)); }
    catch { throw malformed('not JSON'); }
    if (!envelope.success) throw malformed('not a usage answer');
    if (!envelope.data.ok) return failure(envelope.data.error.message);
    const data = schemas.data['usage.read'].safeParse(envelope.data.data);
    if (!data.success) throw malformed('usage.read does not match its schema');
    const { ok, configured, error, planLabel } = data.data;
    return buildResult({ providerId, providerName, ok, configured, error, planLabel, usage: usage(data.data.usage, toUsageWindow) });
  };
  return Object.freeze({ providerId, providerName, icon: guest.icon, guestId: guest.id, providers: [...ids],
    isConfigured: (auth: Auth) => pick(auth, ids, true), fetchQuota });
}
