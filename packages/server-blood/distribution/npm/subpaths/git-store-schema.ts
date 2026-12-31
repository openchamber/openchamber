import { z } from 'zod';
import { isBoolean, isRecord, isString } from './lib/shared/guards.js';
import { isLoopbackHost } from './lib/git/loopback-http.js';
import { isPrivateNetworkHost } from './lib/source-control/private-network-host.js';
import { ERROR_CODES, expectedHydrationStatus, HYDRATION_STATUSES, isSafeDisplayEndpoint, OPERATION_STEPS,
  STATE_ERROR_CODES, TERMINAL_STATES } from './lib/git/network-operation-registry.js';
import type { JsonObject, JsonValue } from './lib/shared/json-values.js';
import type { StoredNetworkRecord, StoredNetworkSnapshot } from './lib/git/network-storage-contracts.js';

export const invalid = <E>(cause?: E) => Object.assign(new Error('Git network operation storage is invalid', { cause }),
  { code: 'GIT_NETWORK_OPERATION_STORAGE_INVALID' });
export const operationId = z.string().regex(/^[A-Za-z0-9_-]{1,200}$/);
const name = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
const id = (limit = 1024) => z.string().min(1).max(limit).refine(s => s.trim() === s && !/[\0\r\n]/.test(s));
const time = z.int().nonnegative();
const identity = z.strictObject({ id: id(512), platform: z.enum(['web', 'desktop']) });
const display = z.string().refine(value => {
  if (!value.includes('://')) return !value.slice(0, value.indexOf(':')).includes('@') && isSafeDisplayEndpoint(value);
  if (!/^http:/i.test(value)) return isSafeDisplayEndpoint(value);
  try {
    const url = new URL(value);
    return url.protocol === 'http:' && (isLoopbackHost(url.hostname) || isPrivateNetworkHost(url.hostname)) &&
      isSafeDisplayEndpoint(value.replace(/^http:/i, 'https:'));
  } catch { return false; }
});
const path = id(4096).refine(s => /^[\x20-\x5b\x5d-\x7e\u0080-\uffff]+$/.test(s) && !/^(?:\/|[A-Za-z]:\/|\.\.(?:\/|$))/.test(s) && !s.includes('/../'));
const endpoint = z.strictObject({ displayUrl: display, fingerprint: id() });
const remote = z.strictObject({ name: id(512), endpoint });
const ref = id(4096).refine(s => s.startsWith('refs/'));
const refs = { sourceRef: ref, destinationRef: ref };
const pair = remote.extend(refs);
const repo = { repositoryId: id(), bindingRevision: time, configRevision: id() };
const base = { ...repo, remote };
const requirement = z.strictObject({ kind: z.enum(['submodule', 'lfs']), path, endpoint });
const operations = {
  'checkout-actions': z.strictObject({ operation: z.literal('checkout-actions') }),
  'checkout-hydration': z.union([z.strictObject({ operation: z.literal('checkout-hydration') }),
    z.strictObject({ operation: z.literal('checkout-hydration'), ...base, requirements: z.array(requirement).max(256) })]),
  clone: z.strictObject({ operation: z.literal('clone'), remote: endpoint,
    destination: z.strictObject({ displayName: id().refine(s => !/[/\\]/.test(s)), fingerprint: id() }) }),
  sync: z.strictObject({ operation: z.literal('sync'), ...repo, fetch: pair, pull: z.strictObject({ destinationRef: ref }), push: pair }),
  'contributor-fetch': z.strictObject({ operation: z.literal('contributor-fetch'), remote, ...refs }),
  'delete-remote-branch': z.strictObject({ operation: z.literal('delete-remote-branch'), ...base, destinationRef: ref }),
  push: z.strictObject({ operation: z.literal('push'), ...base, ...refs, configureUpstream: z.literal(true).optional() }),
  pull: z.strictObject({ operation: z.literal('pull'), ...base, ...refs }),
  fetch: z.union([z.strictObject({ operation: z.literal('fetch'), ...base, ...refs, fetchScope: z.literal('ref').optional() }),
    z.strictObject({ operation: z.literal('fetch'), ...base, fetchScope: z.literal('remote'), force: z.boolean().optional() })]),
};
const targets = new Map<string, z.ZodType>(Object.entries(operations));
const transport: z.ZodType = z.lazy(() => z.union([
  z.strictObject({ mode: z.literal('anonymous'), verification: z.strictObject({ status: z.literal('anonymous') }) }),
  z.strictObject({ mode: z.literal('managed'), verification: z.strictObject({ status: z.literal('verified'), method: z.literal('credential') }) }),
  z.strictObject({ mode: z.literal('system'), verification: z.strictObject({ status: z.literal('unverified'),
    reason: z.enum(['system-credentials', 'local-checkout-actions']) }) }),
  z.strictObject({ fetch: transport, push: transport }),
]));
const error = z.strictObject({ code: z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/),
  message: z.string().min(1).max(4096).refine(s => s.trim() === s && !s.includes('\0')) });
const status = z.string().refine(s => HYDRATION_STATUSES.has(s));
const part = z.strictObject({ path, endpoint: endpoint.optional(), status, error: error.optional() })
  .refine(p => ['succeeded', 'not-needed'].includes(p.status) === !p.error);
const parts = z.array(part).max(256);
const hydration = z.strictObject({ status, lfs: parts, submodules: parts })
  .refine(h => expectedHydrationStatus([...h.submodules, ...h.lfs]) === h.status);
const step = (key: string) => z.strictObject({ step: z.literal(key),
  status: z.enum(['succeeded', 'skipped', 'conflicted', 'failed', 'cancelled']), error: error.optional() })
  .refine(p => ['succeeded', 'skipped'].includes(p.status) === !p.error);
const steps = z.array(name).max(32).refine(list => list.length === new Set(list).size);
const state = z.string().refine(s => s === 'planned' || s === 'running' || TERMINAL_STATES.has(s));
const snapshot = z.strictObject({ operationId, runtimeIdentity: identity, state, completedSteps: steps,
  target: z.looseObject({ operation: name }), transport: transport.nullable(), error: error.optional(), hydration: hydration.optional(),
  stepResults: z.tuple([step('fetch'), step('pull'), step('push')]).optional() });
const record = z.strictObject({ operationId, runtimeIdentity: identity, state, completedSteps: steps, snapshot,
  repositoryId: id().nullable(), targetFingerprints: z.array(id()).max(3), createdAt: time,
  startedAt: time.nullable(), finishedAt: time.nullable(), expiresAt: time.nullable(),
  remotePublicationStarted: z.boolean(), localIntegrationStarted: z.boolean(),
  owner: z.strictObject({ pid: z.int().positive(), host: id(256), instance: id(128) }).optional() });
const forbidden = new Set(['directory', 'temporaryDirectory', 'rawEndpoint', 'credentialId', 'sourceSha', 'destinationSha',
  'expectedRemoteSha', 'output', 'stdout', 'stderr', 'actor']);
const jsonObject = (value: JsonValue | undefined): value is JsonObject => isRecord(value);
function safe(value: JsonValue | undefined, opaque = false, depth = 0, key = '', budget = { count: 0 }): boolean {
  if (++budget.count > 4096 || depth > (opaque ? 8 : 12)) return false;
  if (value === null || isBoolean(value)) return true;
  if (isString(value)) {
    if (key === 'displayUrl') return display.safeParse(value).success;
    if (opaque) return value.length <= 1024 && !/[\0\r\n]|:\/\/|^\/|^[A-Za-z]:[\\/]/.test(value);
    if (key === 'path') return path.safeParse(value).success;
    if (key === 'displayName') return value.length <= 1024 && !/[\0\r\n/\\]/.test(value);
    return value.length <= 65536 && !value.includes('\0');
  }
  if (Array.isArray(value)) return value.length <= (opaque ? 256 : 512) && value.every(v => safe(v, opaque, depth + 1, key, budget));
  if (value === undefined) return false;
  if (!jsonObject(value)) return Number.isSafeInteger(value) && (opaque || value >= 0);
  const entries = Object.entries(value);
  return (!opaque || entries.length <= 64) && entries.every(([k, v]) =>
    !forbidden.has(k) && (!opaque || /^[A-Za-z][A-Za-z0-9]{0,63}$/.test(k)) && safe(v, opaque, depth + 1, k, budget));
}
const field = (value: JsonValue | undefined, key: string) => jsonObject(value) ? value[key] : undefined;
export function metadata({ target }: StoredNetworkSnapshot) {
  const fingerprints = [field(field(target.remote, 'endpoint'), 'fingerprint'), field(target.remote, 'fingerprint'),
    field(field(target.fetch, 'endpoint'), 'fingerprint'), field(field(target.push, 'endpoint'), 'fingerprint'),
    field(target.destination, 'fingerprint')].filter(v => v !== undefined);
  return { repositoryId: isString(target.repositoryId) ? target.repositoryId : null, targetFingerprints: fingerprints };
}
export function assertSnapshot(input: JsonValue): asserts input is StoredNetworkSnapshot {
  if (!safe(input) || !snapshot.safeParse(input).success) throw invalid();
}
const stored = (input: JsonValue): input is StoredNetworkRecord => record.safeParse(input).success;
export function validate(input: JsonValue, key: string, allowForeign = false): asserts input is StoredNetworkRecord {
  if (!stored(input)) throw invalid();
  verify(input, key, allowForeign);
}
export function foreignNames(s: StoredNetworkSnapshot) {
  const errors = [s.error, ...s.stepResults?.map(p => p.error) ?? [], ...s.hydration?.lfs.map(p => p.error) ?? [],
    ...s.hydration?.submodules.map(p => p.error) ?? []];
  return [...targets.has(s.target.operation) ? [] : [`operation ${s.target.operation}`],
    ...s.completedSteps.filter(step => !OPERATION_STEPS.has(step)).map(step => `step ${step}`),
    ...new Set(errors.flatMap(e => e && !ERROR_CODES.has(e.code) ? [`error ${e.code}`] : []))].join(', ');
}
function verify(r: StoredNetworkRecord, key: string, allowForeign: boolean) {
  const { snapshot: s, state, startedAt, finishedAt, expiresAt, createdAt, remotePublicationStarted: publishing, localIntegrationStarted: integrating } = r;
  const op = s.target.operation;
  const schema = targets.get(op);
  const terminal = TERMINAL_STATES.has(state);
  const failure = terminal && state !== 'succeeded';
  const stringify = JSON.stringify;
  if (!safe(s) || key !== r.operationId || key !== s.operationId || s.state !== state ||
    stringify(r.runtimeIdentity) !== stringify(s.runtimeIdentity) || stringify(r.completedSteps) !== stringify(s.completedSteps) ||
    (!allowForeign && foreignNames(s)) || (schema ? !schema.safeParse(s.target).success : !safe(s.target, true)) ||
    (schema && s.transport === null && op !== 'checkout-hydration') ||
    failure !== !!s.error || (s.error && ERROR_CODES.has(s.error.code) && !STATE_ERROR_CODES[state]?.has(s.error.code)) ||
    (s.stepResults ? schema && op !== 'sync' : terminal && op === 'sync') ||
    (state === 'partial' && op === 'clone' && !s.completedSteps.includes('checked-out')) ||
    (s.hydration && (!terminal || state === 'succeeded' && !['not-needed', 'succeeded'].includes(s.hydration.status))) ||
    (startedAt !== null && startedAt < createdAt) || (finishedAt !== null && finishedAt < createdAt) ||
    (expiresAt !== null && (finishedAt === null || expiresAt < finishedAt)) ||
    (state === 'planned' && (startedAt !== null || publishing || integrating)) || (state === 'running' && startedAt === null) ||
    terminal !== (finishedAt !== null) || (terminal && state !== 'outcome-unknown') !== (expiresAt !== null)) throw invalid();
  if (!schema) return;
  const meta = metadata(s);
  if (meta.repositoryId !== r.repositoryId || stringify(meta.targetFingerprints) !== stringify(r.targetFingerprints) ||
    (publishing && !['push', 'delete-remote-branch', 'sync'].includes(op)) || (integrating && op !== 'pull' && op !== 'sync')) throw invalid();
}
