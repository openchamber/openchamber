import { randomUUID } from 'node:crypto';
import { binding } from '../../native.js';
import { changed, check, error, exact, invalid, lease, pack, remoteFor, required, revision, safeRemote, text, transport, unsupported } from '../../git-plan-input.js';
import { clonePlan, hydrationParts } from '../../git-plan-checkout.js';
import { isBoolean, isPlainObject, isString } from '../shared/guards.js';
import type { JsonObject, JsonValue } from '../shared/json-values.js';
import { sourceControlProviderDescriptors } from '../source-control/provider-descriptors.js';
import { redactRemoteUrl } from '../source-control/url-redaction.js';
import { inspectForHydrationPlan } from './hydration-results.js';
import { cloneAndFreeze } from './network-operation-registry.js';
import type { ContributorSelection, ExistingInternal, ExistingTarget, NetworkRemote, ReviewPush, TransportAuthority } from './network-plan-contracts.js';
type API = typeof import('../../../contracts/lib/git/network-operation-plan.js');
const reviewInput = binding<(value: JsonValue | undefined) => ReviewPush>('git.planReview');
const refspec = binding<(source: string, review: ReviewPush) => string>('git.planRefspec');
const mapping = binding<(name: string, raw: string) => { refspec: string; force: boolean }>('git.planMapping');
const same = binding<(selection: ContributorSelection | undefined, input: Omit<ContributorSelection, 'expiresAt'>) => boolean>('git.planSelection');
export const isChangeReviewRemote: API['isChangeReviewRemote'] = (authority, providers = sourceControlProviderDescriptors) =>
  Array.isArray(authority?.primaryOf) && authority.primaryOf.some(id => providers.get(id)?.capabilities.createVia === 'push');
const record = (input: JsonValue | undefined): input is JsonObject => isPlainObject(input);
const managed = () => error('Contributor transfers require managed credentials', 409, 'CONTRIBUTOR_MANAGED_TRANSPORT_REQUIRED');
const selectionRequired = (reason = 'Contributor push destination selection is required') => error(reason, 409, 'DESTINATION_SELECTION_REQUIRED');
const bad = () => error('Git network operation input is invalid');
const base = ['directory', 'repositoryId', 'bindingRevision', 'configRevision'];
const fields = [...base, 'remote', 'transportMode'];
const refs = ['sourceRef', 'destinationRef'];
const branches = ['heads', 'tags'];
const known = new Set(['clone', 'fetch', 'push', 'pull', 'sync', 'delete-remote-branch', 'checkout-hydration']);
const present = <T>(value: T | undefined): T => {
  if (value === undefined) throw new TypeError('Validated Git plan value is missing');
  return value;
};
export const createNetworkOperationPlanner: API['createNetworkOperationPlanner'] = (options = {}) => {
  const { validateGitTransportContext: validate, sourceControlProviders: providers = sourceControlProviderDescriptors,
    listConfirmedHttpOrigins: origins = async () => [], contributorProvenance, resolveRef, resolveSymbolicRef = async () => null,
    resolveRemoteFetchMapping, checkBranchName, inspectCheckoutHydration, runtimeIdentity: runtime, idFactory = () => `git_${randomUUID()}` } = options;
  if (!(validate instanceof Function) || !(resolveRef instanceof Function) || !(resolveSymbolicRef instanceof Function) || !(idFactory instanceof Function)) {
    throw new TypeError('Git network operation planner dependencies are invalid');
  }
  if (!runtime || !exact(runtime, ['id', 'platform'], ['label'])) throw new TypeError('Git network operation runtime identity is invalid');
  required(runtime.id, 'runtime identity id');
  required(runtime.platform, 'runtime identity platform');
  if (runtime.label !== undefined) required(runtime.label, 'runtime identity label');
  const runtimeIdentity = cloneAndFreeze(runtime);
  const createId = () => text(idFactory(), 'operationId', 'operation');
  const selections = new Map<string, ContributorSelection>();
  const prune = () => {
    const now = Date.now();
    for (const [id, value] of selections) if (value.expiresAt <= now) selections.delete(id);
    if (selections.size >= 256) selections.delete(present(selections.keys().next().value));
  };
  const contributor = async (directory: string) => {
    if (!(contributorProvenance?.read instanceof Function)) return null;
    const result = await contributorProvenance.read(directory);
    return result.provenance?.kind === 'contributor-fork' ? result : null;
  };
  const sync = async (input: JsonObject) => {
    if (!exact(input, ['operation', ...base, 'fetch', 'pull', 'push'])) throw error('Git sync operation input is invalid');
    const directory = required(input.directory, 'directory');
    const { fetch, pull, push } = input;
    if (await contributor(directory)) {
      if ([fetch, push].some(v => record(v) && v.transportMode === 'system')) throw managed();
      throw selectionRequired();
    }
    const repositoryId = required(input.repositoryId, 'repositoryId');
    const configRevision = text(input.configRevision, 'configRevision', 'digest');
    const repository = { repositoryId, bindingRevision: revision(input.bindingRevision), configRevision };
    const targetKeys = ['remote', ...refs, 'transportMode'];
    if (!exact(fetch, targetKeys) || !exact(pull, ['destinationRef']) || !exact(push, targetKeys, ['forceWithLease'])) throw error('Git sync targets are invalid');
    const from = remoteFor(fetch.remote);
    const to = remoteFor(push.remote);
    const fetchRefs = { sourceRef: text(fetch.sourceRef, 'fetch sourceRef', 'ref', branches),
      destinationRef: text(fetch.destinationRef, 'fetch destinationRef', 'ref', ['remotes']) };
    const destinationRef = text(pull.destinationRef, 'pull destinationRef', 'ref', ['heads']);
    const pushRefs = { sourceRef: text(push.sourceRef, 'push sourceRef', 'ref', ['heads']),
      destinationRef: text(push.destinationRef, 'push destinationRef', 'ref', branches) };
    if (destinationRef !== pushRefs.sourceRef) throw error('Sync pull destination and push source must match');
    const modes = { fetch: transport(fetch.transportMode), push: transport(push.transportMode) };
    if (modes.push.mode === 'anonymous') throw invalid('Anonymous Git transport is read-only');
    const forceWithLease = lease(push.forceWithLease);
    const read = await validate({ directory, ...repository, remote: from.name, endpointKind: 'fetch' });
    const write = await validate({ directory, ...repository, remote: to.name, endpointKind: 'push' });
    const confirmed = await origins();
    const side = (operation: 'fetch' | 'push', raw: JsonObject, remote: NetworkRemote, authority: TransportAuthority) => {
      const transportMode = modes[operation].mode;
      const transportRevision = check(authority, remote, transportMode, providers, confirmed, true);
      const target: JsonObject = { operation, ...repository, remote: raw.remote, sourceRef: raw.sourceRef, destinationRef: raw.destinationRef };
      if (operation === 'push' && forceWithLease) target.forceWithLease = forceWithLease;
      const result: JsonObject = { directory, target, endpointKind: operation, rawEndpoint: authority.endpoint, transportMode, transportRevision };
      if (authority.credentialId) result.credentialId = authority.credentialId;
      return result;
    };
    const fetchPlan = side('fetch', fetch, from, read);
    const pushPlan = side('push', push, to, write);
    if (await resolveSymbolicRef(directory) !== destinationRef) throw changed('Sync destination is not the checked out branch');
    const destinationSha = text(await resolveRef(directory, destinationRef), 'resolved destination ref', 'sha');
    const pushTarget: JsonObject = { ...to, ...pushRefs };
    if (forceWithLease) pushTarget.forceWithLease = forceWithLease;
    const target = { operation: 'sync', ...repository, fetch: { ...from, ...fetchRefs }, pull: { destinationRef }, push: pushTarget };
    return pack({ operationId: createId(), runtimeIdentity, transport: modes, target }, { directory, destinationSha, fetch: fetchPlan, push: pushPlan });
  };
  const hydrate = async (input: JsonObject) => {
    if (!exact(input, ['operation', ...base, 'remote'])) throw error('Git checkout hydration input is invalid');
    if (!inspectCheckoutHydration) throw unsupported('Checkout hydration is unavailable');
    const directory = required(input.directory, 'directory');
    const repositoryId = required(input.repositoryId, 'repositoryId');
    const configRevision = text(input.configRevision, 'configRevision', 'digest');
    const repository = { repositoryId, bindingRevision: revision(input.bindingRevision), configRevision };
    const remote = remoteFor(input.remote);
    const repositoryAuthority = { directory, ...repository };
    const authority = await validate({ ...repositoryAuthority, remote: remote.name, endpointKind: 'fetch' });
    safeRemote(authority, providers, await origins());
    if (authority.endpointFingerprint !== remote.endpoint.fingerprint || redactRemoteUrl(authority.endpoint) !== remote.endpoint.displayUrl) {
      throw changed('Git checkout hydration source changed');
    }
    const expectedHeadSha = text(await resolveRef(directory, 'HEAD'), 'checkout HEAD', 'sha');
    const context = { directory, parentEndpoint: authority.endpoint, parentRemoteName: remote.name };
    const { inspection, preparedHydrationFailure } = await inspectForHydrationPlan(inspectCheckoutHydration, context, expectedHeadSha);
    if (inspection.headSha !== expectedHeadSha) throw changed('Git checkout changed during hydration planning');
    const { requirements, transfers } = hydrationParts(inspection);
    const target = { operation: 'checkout-hydration', ...repository, remote, requirements };
    const seed = { operationId: createId(), runtimeIdentity, transport: transport(authority.transportMode), target };
    const internal: JsonObject = { directory, endpointKind: 'fetch', transportMode: authority.transportMode,
      transportRevision: text(authority.transportRevision, 'transportRevision', 'digest'), expectedHeadSha, plannedRequirements: requirements,
      plannedTransfers: transfers, plannedSourceRequired: inspection.sourceRequired === true,
      parentEndpoint: context.parentEndpoint, parentRemoteName: context.parentRemoteName, repositoryAuthority };
    if (authority.credentialId) internal.credentialId = authority.credentialId;
    if (preparedHydrationFailure) internal.preparedHydrationFailure = preparedHydrationFailure;
    return pack(seed, internal, authority.endpoint);
  };
  const existing = async (operation: string, input: JsonObject) => {
    const fetch = operation === 'fetch';
    const full = fetch && input.fetchScope === 'remote';
    const push = operation === 'push';
    const deletion = operation === 'delete-remote-branch';
    const forReview = push && Object.hasOwn(input, 'review');
    const keys = ['operation', ...fields];
    if (!full) keys.push(forReview ? 'review' : 'destinationRef');
    if (!full && !deletion) keys.push('sourceRef');
    const optional = push ? (forReview ? ['destinationRef'] : ['forceWithLease', 'configureUpstream', 'destinationSelectionId']) : fetch ? ['fetchScope'] : [];
    if (!exact(input, keys, optional)) throw bad();
    if (fetch && input.fetchScope !== undefined && !full && input.fetchScope !== 'ref') throw error('fetchScope is invalid');
    const directory = required(input.directory, 'directory');
    const fork = await contributor(directory);
    const repositoryId = required(input.repositoryId, 'repositoryId');
    const configRevision = text(input.configRevision, 'configRevision', 'digest');
    const remote = remoteFor(input.remote);
    const sourceRef = full || deletion ? undefined : text(input.sourceRef, 'sourceRef', 'ref', fetch ? [...branches, 'changes'] : branches);
    const review = forReview ? reviewInput(input.review) : undefined;
    if (review && !sourceRef?.startsWith('refs/heads/')) throw error('A push for review sends a branch');
    if (review && input.destinationRef !== undefined && input.destinationRef !== `refs/for/${review.target}`) throw error('destinationRef is invalid');
    const destinations = fetch ? ['remotes', ...branches] : push ? branches : ['heads'];
    const destinationRef = full ? undefined : review ? `refs/for/${review.target}` : text(input.destinationRef, 'destinationRef', 'ref', destinations);
    const decoration = transport(input.transportMode);
    const transportMode = decoration.mode;
    if ((push || deletion) && transportMode === 'anonymous') throw invalid('Anonymous Git transport is read-only');
    if (fork && deletion) throw selectionRequired('Contributor remote deletion requires an exact managed destination selection');
    if (fork && transportMode === 'system') throw managed();
    if (input.configureUpstream !== undefined && !isBoolean(input.configureUpstream)) throw error('configureUpstream is invalid');
    if (input.configureUpstream && (!sourceRef?.startsWith('refs/heads/') || !destinationRef?.startsWith('refs/heads/'))) {
      throw error('configureUpstream requires branch refs');
    }
    const bindingRevision = revision(input.bindingRevision);
    const forceWithLease = lease(input.forceWithLease);
    const endpointKind = push || deletion ? 'push' : 'fetch';
    const authority = await validate({ directory, repositoryId, bindingRevision, configRevision, remote: remote.name, endpointKind });
    const transportRevision = check(authority, remote, transportMode, providers, await origins());
    const reviewHost = review || sourceRef?.startsWith('refs/changes/');
    if (reviewHost && !isChangeReviewRemote(authority, providers)) throw invalid('Review refs are only available on the primary remote of a change host');
    if (review) {
      if (!checkBranchName) throw unsupported('Push for review is unavailable');
      if (await checkBranchName(directory, review.target) !== review.target) throw error('review target is invalid');
    }
    const target: ExistingTarget = { operation, repositoryId, bindingRevision, configRevision, remote };
    const internal: ExistingInternal = { directory, endpointKind, transportMode, transportRevision };
    if (full) {
      if (!resolveRemoteFetchMapping) throw error('Remote Fetch mapping is unavailable', 409, 'STALE_CONFIG');
      const config = mapping(remote.name, await resolveRemoteFetchMapping(directory, remote.name));
      target.fetchScope = 'remote';
      target.force = config.force;
      internal.fetchRefspec = config.refspec;
    } else {
      target.destinationRef = present(destinationRef);
      if (fetch && input.fetchScope === 'ref') target.fetchScope = 'ref';
    }
    if (sourceRef) target.sourceRef = sourceRef;
    if (forceWithLease) target.forceWithLease = forceWithLease;
    if (input.configureUpstream) target.configureUpstream = true;
    if (push) {
      const sourceSha = text(await resolveRef(directory, present(sourceRef)), 'resolved source ref', 'sha');
      if (fork) {
        if (!input.destinationSelectionId) throw selectionRequired();
        const key = required(input.destinationSelectionId, 'destinationSelectionId');
        prune();
        if (!same(selections.get(key), { worktreeId: fork.worktreeId, provenanceRevision: fork.revision, repositoryId, bindingRevision,
          configRevision, sourceSha, remoteName: remote.name, endpointFingerprint: authority.endpointFingerprint, destinationRef: present(destinationRef) })) {
          throw selectionRequired();
        }
        selections.delete(key);
      }
      internal.sourceSha = sourceSha;
      if (review) internal.pushRefspec = refspec(sourceSha, review);
    }
    if (reviewHost) internal.changeReviewRemote = true;
    if (fork) internal.contributorAuthority = { worktreeId: fork.worktreeId, revision: fork.revision };
    if (operation === 'pull') {
      if (await resolveSymbolicRef(directory) !== destinationRef) throw changed('Pull destination is not the checked out branch');
      internal.destinationSha = text(await resolveRef(directory, present(destinationRef)), 'resolved destination ref', 'sha');
    }
    if (authority.credentialId) internal.credentialId = authority.credentialId;
    return pack({ operationId: createId(), runtimeIdentity, transport: decoration, target }, internal, authority.endpoint);
  };
  return {
    async planNetworkOperation(input) {
      if (!record(input) || !isString(input.operation) || !known.has(input.operation)) throw bad();
      switch (input.operation) {
        case 'clone': return clonePlan(input, options, providers, origins, runtimeIdentity, createId);
        case 'sync': return sync(input);
        case 'checkout-hydration': return hydrate(input);
        default: return existing(input.operation, input);
      }
    },
    async issueContributorDestination(input) {
      if (!exact(input, [...fields, ...refs, 'provenanceRevision'])) throw error('Contributor destination selection input is invalid');
      const directory = required(input.directory, 'directory');
      const fork = await contributor(directory);
      if (!fork || fork.revision !== input.provenanceRevision) throw selectionRequired();
      if (input.transportMode !== 'managed') throw managed();
      const remote = remoteFor(input.remote);
      const bindingRevision = input.bindingRevision;
      if (!Number.isSafeInteger(bindingRevision) || !Number.isInteger(fork.revision) || fork.revision < 1 || Number(bindingRevision) < 0) {
        throw error('Contributor destination selection revisions are invalid');
      }
      const sourceRef = text(input.sourceRef, 'sourceRef', 'ref', ['heads']);
      const destinationRef = text(input.destinationRef, 'destinationRef', 'ref', branches);
      const authority = await validate({ directory, repositoryId: required(input.repositoryId, 'repositoryId'), bindingRevision: revision(bindingRevision),
        configRevision: text(input.configRevision, 'configRevision', 'digest'), remote: remote.name, endpointKind: 'push' });
      if (authority.transportMode !== 'managed' || !authority.credentialId || authority.endpointFingerprint !== remote.endpoint.fingerprint ||
        redactRemoteUrl(authority.endpoint) !== remote.endpoint.displayUrl) throw changed();
      const sourceSha = text(await resolveRef(directory, sourceRef), 'resolved source ref', 'sha');
      prune();
      const selectionId = `git_destination_${randomUUID()}`;
      const expiresInMs = 900000;
      selections.set(selectionId, Object.freeze({ worktreeId: fork.worktreeId, provenanceRevision: fork.revision,
        repositoryId: input.repositoryId, bindingRevision: revision(bindingRevision), configRevision: input.configRevision, sourceSha,
        remoteName: remote.name, endpointFingerprint: authority.endpointFingerprint, destinationRef, expiresAt: Date.now() + expiresInMs }));
      return Object.freeze({ selectionId, provenanceRevision: fork.revision, sourceSha, expiresInMs });
    },
  };
};
