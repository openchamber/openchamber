import { binding } from './native.js';
import { failureOf, type Transport } from './git-network-transport.js';
import type { Processes } from './git-network-process.js';
import { createNetworkOperationRegistry, type RegistrySnapshot } from './lib/git/network-operation-registry.js';
import { isCheckoutObjectsPlan } from './lib/git/checkout-objects.js';
import { parseGitCredentialReference, normalizeGitRemoteEndpoint } from './lib/git/credential-resolver.js';
import { createAuxiliaryTransfers, type AuxiliaryPlan } from './lib/git/auxiliary-transfer.js';
import { fingerprintRemoteUrl, redactRemoteUrl } from './lib/source-control/url-redaction.js';
import { awaitPhase, operationError } from './lib/git/network-phase.js';
import { withDerivedFromRemote } from './lib/git/hydration-results.js';
import { isString } from './lib/shared/guards.js';
import type { AuditPlan } from './lib/source-control/audit-storage.js';
import type { AuditPlans, AuxiliaryAuthority, CheckoutActionsPlan, ClonePlan, Completion, ContributorPlan, ExecutionControls,
  ExecutionPlan, HydrationPlan, LeasedTransportContext, NetworkOperationsOptions, SyncPlan, TransportPlan } from './lib/git/network-execution-contracts.js';
type Store = NonNullable<NetworkOperationsOptions['auditStore']>;
type Executor = (plan: ExecutionPlan, controls: ExecutionControls, deadline?: number) => Promise<Completion>;
type Single = Extract<AuditPlan['transportReference'], { kind: 'managed' | 'anonymous' | 'system' }>;
const auditPart = binding<(part: AuxiliaryAuthority) => Single>('git.auditPart');
const auditPlan = binding<(plans: AuditPlans, account: string | null) => AuditPlan>('git.auditNetwork');
export const isHydration = (plan: ExecutionPlan): plan is HydrationPlan => plan.target.operation === 'checkout-hydration' && !isCheckoutObjectsPlan(plan);
export const isClone = (plan: ExecutionPlan): plan is ClonePlan => plan.target.operation === 'clone';
export const isSync = (plan: ExecutionPlan | TransportPlan): plan is SyncPlan => plan.target.operation === 'sync';
export const isContributor = (plan: ExecutionPlan): plan is ContributorPlan => plan.target.operation === 'contributor-fetch';
export const isActions = (plan: ExecutionPlan): plan is CheckoutActionsPlan => plan.target.operation === 'checkout-actions';
export function providerAccount(plan: ExecutionPlan | TransportPlan) {
  if (plan.target.operation === 'checkout-hydration' && !isCheckoutObjectsPlan(plan)) return null;
  const parts = isSync(plan) ? [plan.fetch, plan.push] : [plan];
  const accounts = new Set<string>();
  for (const part of parts) {
    if (!('transportMode' in part) || part.transportMode !== 'managed') continue;
    try {
      const ref = parseGitCredentialReference(part.credentialId);
      if (ref.transport !== 'https') return null;
      accounts.add(ref.providerUserId);
    } catch { return null; }
  }
  return accounts.size === 1 ? accounts.values().next().value ?? null : null;
}
function finish(audit: Store, result: RegistrySnapshot) {
  return audit.finish(`git:${result.operationId}`, { state: result.state, errorCode: result.error?.code ?? null,
    steps: [...result.completedSteps, ...result.stepResults?.map(value => `${value.step}:${value.status}`) ?? []] });
}
export function auditedRegistry({ auditStore: audit, operationStore: store }: NetworkOperationsOptions,
  { cancelChild }: Processes, executor: Executor) {
  const registry = createNetworkOperationRegistry({ cancelChild, store });
  if (audit && ![audit.plan, audit.start, audit.finish].every(fn => fn instanceof Function)) throw new TypeError('Git network operation audit store is invalid');
  const starts = new Map<string, Promise<{ pending: Promise<RegistrySnapshot> }>>();
  const running = new Map<string, Promise<RegistrySnapshot>>();
  async function register(plans: AuditPlans) {
    const snapshot = await registry.register(plans);
    if (!audit) return snapshot;
    try {
      const claim = await audit.plan(auditPlan(plans, providerAccount(plans.internalPlan)));
      if (claim?.status === 'existing') throw Object.assign(new Error('Source control audit record already exists'), { code: 'SOURCE_CONTROL_AUDIT_CONFLICT' });
      return snapshot;
    } catch (cause) {
      await registry.cancel(plans.publicPlan.operationId);
      throw cause;
    }
  }
  function execute(id: string, deadline?: number) {
    const start = () => registry.start(id, (plan, controls) => executor(plan, controls, deadline));
    if (!audit) return start();
    const active = running.get(id);
    if (active) return active;
    const ready = Promise.resolve(registry.get(id)).then(async snapshot => {
      if (snapshot.state === 'planned') await audit.start(`git:${id}`);
      return { pending: start() };
    });
    starts.set(id, ready);
    const operation = ready.then(value => value.pending).then(async snapshot => {
      await finish(audit, snapshot);
      return snapshot;
    });
    running.set(id, operation);
    const clear = () => { starts.delete(id); running.delete(id); };
    void operation.then(clear, clear);
    return operation;
  }
  async function cancelAudited(id: string, audit: Store) {
    const start = starts.get(id);
    if (start) await start;
    const result = await registry.cancel(id);
    if (!['planned', 'running'].includes(result.state)) await finish(audit, result);
    return result;
  }
  return { register, execute, get: registry.get, cancel: (id: string) => audit ? cancelAudited(id, audit) : registry.cancel(id) };
}
const grantRequired = () => operationError('GIT_AUXILIARY_AUTHORIZATION_REQUIRED', 'Git auxiliary endpoint authorization is required', 409);
const changed = () => operationError('REMOTE_CHANGED', 'Git auxiliary endpoint grant changed', 409);
type Source = Pick<HydrationPlan, 'directory' | 'authorityDirectory' | 'repositoryAuthority' | 'parentRemoteName' | 'auxiliaryGrants'>;
type Kind = 'submodule' | 'lfs';
type Context = Parameters<NonNullable<NetworkOperationsOptions['validateGitAuxiliaryContext']>>[0];
export const sameAuthority = (a: AuxiliaryAuthority, b: AuxiliaryAuthority) => (a.endpoint ?? a.rawEndpoint) === (b.endpoint ?? b.rawEndpoint) &&
  a.endpointFingerprint === b.endpointFingerprint && a.transportMode === b.transportMode &&
  (a.credentialId ?? null) === (b.credentialId ?? null) && (a.transportRevision ?? null) === (b.transportRevision ?? null);
type OpenTransfer = { authority: AuxiliaryAuthority; auxiliaryPlan: AuxiliaryPlan; context: LeasedTransportContext; foundAfterPlanning: boolean };
export type Auxiliary = ReturnType<typeof createAuxiliaryTransfers> & {
  open(plan: HydrationPlan, kind: Kind, rawEndpoint: string, controls: ExecutionControls, deadline: number,
    foundAfterPlanning?: boolean, lfsDerivedFromRemote?: string): Promise<OpenTransfer>;
  current(plan: Source, kind: Kind, rawEndpoint: string, controls: ExecutionControls | undefined, deadline: number, derived?: string): Promise<AuxiliaryAuthority>;
  prepare(plans: AuditPlans, deadline: number): Promise<AuditPlans>;
};
export function auxiliaryAccess({ auditStore, runtimeIdentity, validateGitAuxiliaryContext: validate }: NetworkOperationsOptions,
  { command, run }: Processes, access: Transport): Auxiliary {
  async function current(plan: Source, kind: Kind, rawEndpoint: string, controls: ExecutionControls | undefined,
    deadline: number, derived?: string): Promise<AuxiliaryAuthority> {
    if (plan.auxiliaryGrants) {
      const fingerprint = fingerprintRemoteUrl(rawEndpoint);
      const displayUrl = redactRemoteUrl(rawEndpoint);
      const grant = plan.auxiliaryGrants.find(item => item.kind === kind && item.endpoint.fingerprint === fingerprint && item.endpoint.displayUrl === displayUrl);
      if (!grant) throw grantRequired();
      return { endpoint: rawEndpoint, endpointFingerprint: fingerprint, transportMode: grant.transportMode, credentialId: grant.credentialId };
    }
    if (!validate || !plan.repositoryAuthority) throw grantRequired();
    const input: Context = { ...plan.repositoryAuthority, directory: plan.authorityDirectory ?? plan.directory, kind, rawEndpoint };
    if (plan.parentRemoteName) input.parentRemote = plan.parentRemoteName;
    return awaitPhase(() => validate(withDerivedFromRemote(input, derived)), controls, deadline);
  }
  async function prepare(plans: AuditPlans, deadline: number): Promise<AuditPlans> {
    const plan = plans.internalPlan;
    if (!isHydration(plan)) return plans;
    const seen = new Set<string>();
    const plannedAuxiliaryAuthorities: AuxiliaryAuthority[] = [];
    for (const { kind, endpoint, rawEndpoint, derivedFromRemote } of plan.plannedTransfers ?? []) {
      const key = `${kind}\0${endpoint.fingerprint}`;
      if (seen.has(key)) continue;
      seen.add(key);
      let authority;
      try { authority = await current(plan, kind, rawEndpoint, undefined, deadline, derivedFromRemote); }
      catch (cause) {
        if (failureOf(cause).code === 'GIT_AUXILIARY_AUTHORIZATION_REQUIRED') continue;
        throw cause;
      }
      const { transportMode, transportRevision, credentialId, endpointFingerprint } = authority;
      if (authority.endpoint !== rawEndpoint || endpointFingerprint !== endpoint.fingerprint || !['managed', 'anonymous', 'system'].includes(transportMode) ||
        !isString(transportRevision) || !transportRevision || (transportMode === 'managed' ? !isString(credentialId) || !credentialId : credentialId !== undefined) ||
        (transportMode === 'anonymous' && normalizeGitRemoteEndpoint(rawEndpoint).protocol !== 'https')) throw changed();
      const item: AuxiliaryAuthority = { kind, rawEndpoint, endpointFingerprint, transportMode, transportRevision };
      if (credentialId) item.credentialId = credentialId;
      plannedAuxiliaryAuthorities.push(item);
    }
    return { publicPlan: plans.publicPlan, internalPlan: { ...plan, plannedAuxiliaryAuthorities } };
  }
  async function open(plan: HydrationPlan, kind: Kind, rawEndpoint: string, controls: ExecutionControls, deadline: number,
    foundAfterPlanning = false, lfsDerivedFromRemote?: string) {
    const pinned = plan.plannedAuxiliaryAuthorities?.find(item => item.kind === kind && item.rawEndpoint === rawEndpoint);
    if (plan.plannedAuxiliaryAuthorities && !pinned && !foundAfterPlanning) throw grantRequired();
    const read = () => current(plan, kind, rawEndpoint, controls, deadline, lfsDerivedFromRemote);
    const authority = pinned ?? await read();
    if (pinned && !sameAuthority(pinned, await read())) throw changed();
    const auxiliaryPlan: AuxiliaryPlan = { operationId: plan.operationId, directory: plan.directory, rawEndpoint, transportMode: authority.transportMode,
      credentialId: authority.credentialId, auxiliaryKind: kind, lfsDerivedFromRemote, target: { operation: 'clone' } };
    const context = await access.transport(auxiliaryPlan, { ...controls, updateTransportMetadata: () => undefined }, deadline);
    try {
      if (!sameAuthority(authority, await read())) throw changed();
      return { authority, auxiliaryPlan, context, foundAfterPlanning };
    } catch (cause) {
      await access.safeRevoke(context, plan.operationId);
      throw cause;
    }
  }
  const transfers = createAuxiliaryTransfers({ auditStore, runtimeIdentity, cleanupTimeoutMs: 5000, auditTransportPart: auditPart,
    currentAuxiliaryAuthority: current, sameAuxiliaryAuthority: sameAuthority, commandResult: command, run });
  return { ...transfers, open, current, prepare };
}
