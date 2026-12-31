import { z } from 'zod';
import { binding } from './native.js';
import { hasExactKeys, isPlainObject } from './lib/shared/guards.js';
import type { JsonObject, JsonValue } from './lib/shared/json-values.js';
import { redactRemoteUrl } from './lib/source-control/url-redaction.js';
import { cloneAndFreeze } from './lib/git/network-operation-registry.js';
import { isSafeTransferEndpoint } from './lib/git/transfer-endpoint.js';
import { normalizeGitRemoteEndpoint } from './lib/git/credential-resolver.js';
import type { NetworkRemote, NetworkRuntimeIdentity, PlannerOptions, TransportAuthority, TransportMode } from './lib/git/network-plan-contracts.js';
export type Planner = ReturnType<typeof import('../contracts/lib/git/network-operation-plan.js').createNetworkOperationPlanner>;
export type Plan = Awaited<ReturnType<Planner['planNetworkOperation']>>;
export type Providers = NonNullable<PlannerOptions['sourceControlProviders']>;
type Decoration = Exclude<Plan['publicPlan']['transport'], { fetch: object }>;
type Seed = { operationId: string; runtimeIdentity: NetworkRuntimeIdentity; transport: Plan['publicPlan']['transport']; target: JsonObject };
const bundle = binding<(seed: Seed, internal: JsonObject, endpoint: string | undefined, freeze: typeof cloneAndFreeze) => Plan>('git.planBundle');
export const pack = (seed: Seed, internal: JsonObject, raw?: string) => bundle(seed, internal, raw, cloneAndFreeze);
export const transport = binding<(mode: JsonValue | undefined) => Decoration>('git.planTransport');
export const text = binding<(value: JsonValue | undefined, name: string, kind: 'text' | 'sha' | 'digest' | 'fingerprint' | 'operation' | 'path' | 'ref',
  spaces?: string[]) => string>('git.planText');
export const required = (value: JsonValue | undefined, name: string) => text(value, name, 'text');
export const exact = (input: JsonValue | undefined, keys: string[], optional: string[] = []): input is JsonObject =>
  isPlainObject(input) && hasExactKeys(input, keys, optional);
export const error = (message: string, status = 400, code = 'INVALID_GIT_NETWORK_OPERATION') => Object.assign(new Error(message), { code, status });
export const changed = (message = 'Git network operation authority changed') => error(message, 409, 'GIT_NETWORK_OPERATION_AUTHORITY_CHANGED');
export const unsupported = (message: string) => error(message, 501, 'RUNTIME_UNSUPPORTED');
export const invalid = (message: string) => error(message, 400, 'INVALID_REQUEST');
export const revision = (input: JsonValue | undefined) => {
  const parsed = z.int().nonnegative().safeParse(input);
  if (!parsed.success) throw error('bindingRevision is required');
  return parsed.data;
};
export const lease = (input: JsonValue | undefined) => {
  if (input === undefined) return undefined;
  if (!exact(input, ['expectedRemoteSha'])) throw error('forceWithLease is invalid');
  return { expectedRemoteSha: text(input.expectedRemoteSha, 'expectedRemoteSha', 'sha') };
};
export function remoteFor(input: JsonValue | undefined): NetworkRemote {
  if (!exact(input, ['name', 'endpoint']) || !exact(input.endpoint, ['displayUrl', 'fingerprint'])) throw error('remote is invalid');
  return { name: required(input.name, 'remote name'), endpoint: {
    displayUrl: required(input.endpoint.displayUrl, 'remote displayUrl'), fingerprint: text(input.endpoint.fingerprint, 'remote fingerprint', 'digest'),
  } };
}
export function safeRemote({ endpoint, transportMode }: TransportAuthority, providers: Providers, confirmedHttp: readonly string[]) {
  if (isSafeTransferEndpoint(required(endpoint, 'Git endpoint'), providers, { confirmedHttp, httpsName: transportMode === 'system' })) return;
  const url = URL.parse(endpoint);
  if (url && url.protocol !== 'ssh:' && (url.username || url.password)) {
    url.username = '';
    url.password = '';
    if (isSafeTransferEndpoint(url.href, providers, { confirmedHttp })) throw error('Git remote URL has a name before @', 400, 'INVALID_GIT_REMOTE_USERINFO');
  }
  throw error('Git endpoint is invalid');
}
export function check(authority: TransportAuthority, remote: NetworkRemote, mode: TransportMode, providers: Providers, confirmed: readonly string[], sync = false) {
  const revision = text(authority.transportRevision, 'transportRevision', 'digest');
  safeRemote(authority, providers, confirmed);
  const display = redactRemoteUrl(authority.endpoint);
  if (mode === 'anonymous' && (authority.credentialId !== undefined || normalizeGitRemoteEndpoint(display).protocol !== 'https')) {
    throw unsupported('Anonymous Git transport requires credential-free HTTPS');
  }
  if (authority.endpointFingerprint !== remote.endpoint.fingerprint || display !== remote.endpoint.displayUrl || authority.transportMode !== mode) throw changed();
  if (mode === 'managed' && !authority.credentialId) throw changed(sync ? undefined : 'Managed Git transport credential is required');
  return revision;
}
