import { binding } from '../../native.js';
import { asNonEmptyString, isRecord } from '../shared/guards.js';
import { sourceControlProviderDescriptors } from '../source-control/provider-descriptors.js';
import { fingerprintRemoteUrl, redactRemoteUrl } from '../source-control/url-redaction.js';
import { forkRemoteName } from './contributor-remote.js';
import { allowsManagedHttpsInstance, normalizeGitRemoteEndpoint } from './credential-resolver.js';
import { createWithPlannedRemote, hydrateFollowingPlannedRemotes } from './planned-remotes.js';
import type { RepositoryAuthority, SourceRequest } from './network-execution-contracts.js';
import type { WorktreeServerOptions } from './service-contracts.js';
import type { WorktreeCreationInput } from '../../../contracts/lib/git/worktree-creation.js';
export type { WorktreeCreationInput };

type API = typeof import('../../../contracts/lib/git/worktree-creation.js');
type Options = Parameters<API['createWorktreeCreation']>[0];
type Source = Awaited<ReturnType<NonNullable<Options['resolveChangeRequestSource']>>>;
type Account = Awaited<ReturnType<NonNullable<Options['resolveSourceControlAccount']>>>;
type Reference = Parameters<NonNullable<Options['createHttpsCredentialReference']>>[0];
type Endpoint = ReturnType<typeof normalizeGitRemoteEndpoint>;
type Hydrate = NonNullable<WorktreeServerOptions['hydrateCheckout']>;
export class WorktreeCreationError extends Error {
  declare status: number;
  declare code: string | undefined;
  declare remoteName?: unknown;
  constructor(message: string, status: number, code?: string, details: { remoteName?: unknown } = {}) {
    super(message);
    this.name = 'WorktreeCreationError';
    this.status = status;
    this.code = code;
    Object.assign(this, details);
  }
}
export const hasClientContributorAuthority = binding<API['hasClientContributorAuthority']>('git.clientAuthority');
const change = binding<(input: WorktreeCreationInput, source: Source, push: boolean, transfer: boolean) =>
  { input: WorktreeCreationInput; destinationRef: string } | null>('git.changeInput');
const credential = binding<(account: Account, context: Source['context']) => Reference | null>('git.changeCredential');
const matches = binding<(remote: Endpoint, head: Endpoint, instance: string) => boolean>('git.enterpriseHead');
function matchesPrimary(source: Source, mode?: string) {
  let url = source.remoteUrl;
  if (mode === 'system' && url && URL.canParse(url)) {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' && parsed.username && !parsed.password) {
      parsed.username = '';
      url = parsed.href;
    }
  }
  try { return matches(normalizeGitRemoteEndpoint(url), normalizeGitRemoteEndpoint(source.endpoint), source.context.instance); }
  catch { return false; }
}
const unsupported = () => new WorktreeCreationError('Contributor worktrees are unavailable', 501, 'RUNTIME_UNSUPPORTED');
export const createWorktreeCreation: API['createWorktreeCreation'] = ({
  getGitLibraries: load, networkOperations: network, getSourceControlBinding: readBinding, contributorProvenance,
  resolveChangeRequestSource: resolveSource, createHttpsCredentialReference: reference, resolveSourceControlAccount: account,
  worktreeBootstrapStore: bootstrapStore, disposeInstance,
}) => {
  async function resolve(directory: string, request: SourceRequest): Promise<Source> {
    if (!(resolveSource instanceof Function)) throw unsupported();
    const source = await resolveSource(request);
    if (source.classification !== 'same-repository') {
      const owner = source.sourceProject?.owner;
      return owner ? Object.freeze({ ...source, requestedRemoteName: forkRemoteName(owner) }) : source;
    }
    const git = await load();
    const remote = (await git.getRepositoryRemoteUrls(directory)).find(row => row.name === source.context.primaryRemote);
    return remote?.fetchUrl ? Object.freeze({ ...source, requestedRemoteName: remote.name, remoteUrl: remote.fetchUrl }) : source;
  }
  function prepare(input: WorktreeCreationInput, source: Source, transfer: boolean) {
    const descriptor = sourceControlProviderDescriptors.get(source.context?.provider);
    const result = change(input, source, descriptor?.capabilities.createVia === 'push', transfer);
    if (!result) throw new WorktreeCreationError('Change request head is not a branch this repository can check out', 409, 'INVALID_REQUEST');
    return { ...result, descriptor };
  }
  async function acquire(directory: string, request: WorktreeCreationInput, sourceRequest: SourceRequest) {
    const { validateWorktreeCreate } = await load();
    if (!(resolveSource instanceof Function) || !(reference instanceof Function) || !(account instanceof Function) ||
      !(network?.transferContributorHead instanceof Function)) throw unsupported();
    const source = await resolve(directory, sourceRequest);
    const { descriptor, destinationRef, input } = prepare(request, source, true);
    const validation = await validateWorktreeCreate(directory, input);
    if (!validation.ok && validation.errors.some(item => item.code !== 'contributor_transfer_unavailable')) {
      const conflict = validation.errors.find(item => item.code === 'remote_name_collision');
      if (conflict) throw new WorktreeCreationError(conflict.message, 409, 'CONTRIBUTOR_REMOTE_COLLISION', { remoteName: input.ensureRemoteName });
      throw new WorktreeCreationError(validation.errors.map(item => item.message).filter(Boolean).join('\n') ||
        'Failed to validate worktree creation', 409, 'INVALID_REQUEST');
    }
    const { context } = source;
    const enterprise = context.provider === 'github' && source.classification === 'same-repository' && descriptor !== null &&
      !allowsManagedHttpsInstance(descriptor, context.instance);
    const methods = descriptor?.authMethods;
    if (enterprise || (methods?.cli && methods.cli.kind === 'service' && !methods.pat)) {
      if (source.classification !== 'same-repository') {
        throw new WorktreeCreationError('Service-login worktrees require a head in the primary remote repository', 501, 'RUNTIME_UNSUPPORTED');
      }
      if (!readBinding) throw new TypeError('getSourceControlBinding is not a function');
      const { repository, binding: selected } = await readBinding(directory);
      const name = context.primaryRemote;
      const transportMode = selected ? selected.remotes.find(row => row.name === name)?.mode : 'system';
      if (enterprise && !matchesPrimary(source, transportMode)) {
        throw new WorktreeCreationError('The primary remote must point to the GitHub Enterprise pull request head repository', 409, 'RUNTIME_UNSUPPORTED');
      }
      const plan = await network.plan({
        operation: 'fetch', directory, repositoryId: context.repositoryId, bindingRevision: context.bindingRevision,
        configRevision: repository.configRevision, remote: { name, endpoint: {
          displayUrl: redactRemoteUrl(source.remoteUrl), fingerprint: fingerprintRemoteUrl(source.remoteUrl),
        } }, transportMode, sourceRef: source.headRef, destinationRef,
      });
      const transfer = await network.execute(plan.operationId);
      if (transfer.state !== 'succeeded') {
        throw new WorktreeCreationError(transfer.error?.message || 'Change request head fetch failed', 409, transfer.error?.code || 'UNKNOWN');
      }
      await resolveSource(sourceRequest);
      return { source: { ...source, endpoint: source.remoteUrl }, input: { ...input, contributorTransferComplete: true } };
    }
    const identity = credential(await account(context), context);
    if (!identity) throw new WorktreeCreationError('Contributor credential is unavailable', 409, 'AUTHENTICATION_REQUIRED');
    const transfer = await network.transferContributorHead({ directory, sourceRequest, source, destinationRef, credentialId: reference(identity) });
    if (transfer.state !== 'succeeded') {
      const code = transfer.error?.code || 'UNKNOWN';
      throw new WorktreeCreationError(transfer.error?.message || 'Contributor head transfer failed', code === 'AUTHENTICATION_REQUIRED' ? 401 : 409, code);
    }
    return { source, input: { ...input, contributorTransferComplete: true } };
  }
  return {
    async validationInput(directory, input) {
      if (!input.changeRequestSource) return input;
      return prepare(input, await resolve(directory, input.changeRequestSource), false).input;
    },
    async create(directory, request) {
      const { createWorktree, validateWorktreeCreate, seedBranchTaskTitle, markGeneratedBranchName } = await load();
      if (!(createWorktree instanceof Function) || !(validateWorktreeCreate instanceof Function)) {
        throw new WorktreeCreationError('Worktree creation is not available', 501);
      }
      if (hasClientContributorAuthority(request)) {
        throw new WorktreeCreationError('Invalid contributor worktree request', 400, 'INVALID_CONTRIBUTOR_WORKTREE');
      }
      if (!(network?.hydrateBoundCheckout instanceof Function) || !(bootstrapStore?.read instanceof Function) || !(bootstrapStore?.write instanceof Function)) {
        throw new WorktreeCreationError('Worktree checkout bootstrap is not available', 501);
      }
      const { input, source } = request?.changeRequestSource ? await acquire(directory, request, request.changeRequestSource)
        : { input: request || {}, source: null };
      const hydrate = (repositoryAuthority: RepositoryAuthority | null, checkout: Parameters<Hydrate>[0]) =>
        network.hydrateBoundCheckout({ directory: checkout.directory, parentRemoteName: checkout.parentRemoteName,
          parentEndpoint: source?.endpoint, repositoryAuthority });
      const create = (hydrateCheckout: Hydrate) => createWorktree(directory, input, {
        contributorProvenance, contributorSource: source, hydrateCheckout, bootstrapStore, disposeInstance,
      });
      try {
        const result = readBinding instanceof Function ? await createWithPlannedRemote({
          directory, readBinding, serialize: input.contributorFork === true,
          remote: input.ensureRemoteName && input.ensureRemoteUrl ? { name: input.ensureRemoteName, url: input.ensureRemoteUrl } : undefined,
          create: pinned => create(checkout => hydrateFollowingPlannedRemotes(pinned, authority => hydrate(authority, checkout))),
        }) : await create(checkout => hydrate(null, checkout));
        const title = asNonEmptyString(request?.taskTitle);
        if (title && seedBranchTaskTitle instanceof Function) await seedBranchTaskTitle(directory, result?.branch, title);
        const name = asNonEmptyString(request?.generatedBranchName);
        if (name && name === result?.branch && markGeneratedBranchName instanceof Function) {
          await markGeneratedBranchName(directory, name, asNonEmptyString(request?.generatedBranchPrefix));
        }
        return result;
      } catch (error) {
        if (isRecord(error) && error.code === 'CONTRIBUTOR_REMOTE_COLLISION') {
          throw new WorktreeCreationError('Contributor remote name is already used by a different endpoint', 409,
            'CONTRIBUTOR_REMOTE_COLLISION', { remoteName: 'remoteName' in error ? error.remoteName : undefined });
        }
        throw error;
      }
    },
  };
};
