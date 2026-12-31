import { binding } from '../../native.js';
import { forgeSession } from '../../forge-session.js';
import { createPatAccountAuth, type PatAccountAuthOptions } from '../source-control/pat-account-auth.js';
import { createStandardMutations } from '../source-control/standard-mutations.js';
import { classifyNotAppliedMutationError } from '../source-control/mutation-classification.js';
import { normalizeSshUrl, parseSshUrl } from '../source-control/ssh-url.js';
import { classifyGiteaFailure, createGiteaClient } from './client.js';
import { giteaDescriptor } from './descriptor.js';
import { createGtCli } from './gt-cli.js';
import { isForgejoVersion, probeGiteaVersion, verifyGiteaToken } from './verify.js';
import { createGiteaResourceService, type GiteaResourceOptions } from './resources.js';
import { readFailure, readReferencesAcross, readReferencesAcrossRequest } from './references-across.js';
export type { GiteaProviderOptions, GiteaFamilyProviderOptions } from '../../../contracts/lib/gitea/provider.js';
type Api = typeof import('../../../contracts/lib/gitea/provider.js');
type Provider = ReturnType<Api['createGiteaFamilyProvider']>;
type Resources = Provider['resources'];
type Service = ReturnType<typeof createGiteaResourceService>;
type Write = Provider['mutations'];
type Edition = Api['GITEA_EDITIONS'][keyof Api['GITEA_EDITIONS']];
type Found = Awaited<ReturnType<Service['findChangeRequest']>>;
type Source = Parameters<Resources['resolveChangeRequestSource']>[0];
type Prepared = ReturnType<Write['prepare']>;
const prepare = binding<(standard: ReturnType<typeof createStandardMutations>, label: string,
  request: Parameters<Write['prepare']>[0]) => Prepared>('forges.familyPrepare');
const target = binding<(service: Service, step: Parameters<Write['resolveTarget']>[0]) =>
  ReturnType<Write['resolveTarget']>>('forges.familyTarget');
const write = binding<<R extends boolean>(service: Service, step: Parameters<Write['perform']>[0], reconcile: R) =>
  ReturnType<Write[R extends true ? 'reconcile' : 'perform']>>('forges.familyWrite');
const head = binding<<T extends Source | null>(found: Found, label: string, args: T) =>
  Awaited<ReturnType<Resources[T extends null ? 'readChangeRequestHead' : 'resolveChangeRequestSource']>>>('forges.familyHead');
const owner = binding<(probe: Parameters<NonNullable<PatAccountAuthOptions['ownerElsewhere']>>[0],
  current: Edition, gitea: Edition, forgejo: Edition) => Edition | null>('forges.familyOwner');

export const GITEA_EDITIONS: Api['GITEA_EDITIONS'] = Object.freeze({
  gitea: Object.freeze({ id: 'gitea', label: 'Gitea', minimum: '1.21',
    serves: (version: Parameters<typeof isForgejoVersion>[0]) => !isForgejoVersion(version) }),
  forgejo: Object.freeze({ id: 'forgejo', label: 'Forgejo', minimum: '7.0', serves: isForgejoVersion }),
});

export const createGiteaFamilyProvider: Api['createGiteaFamilyProvider'] = ({
  edition, descriptor, events, authStore, store, cli = null, fetch: fetchImpl = (url, init) => fetch(url, init),
  timeoutMs = 15000, createClient = createGiteaClient, createResourceService = createGiteaResourceService, resolveRepos,
}) => {
  const { id, label } = descriptor;
  const client = { fetch: fetchImpl, timeoutMs, label };
  const accounts = createPatAccountAuth({
    descriptor, store: store === undefined && authStore?.section instanceof Function ? authStore.section(id) : store ?? authStore,
    events, cli, classifyFailure: classifyGiteaFailure,
    verify: (origin, token) => verifyGiteaToken({ ...client, origin, token }),
    async probe(origin, token: string | null = null) {
      const { version, supported, edition: detected } = await probeGiteaVersion({ ...client, origin, token });
      const result = { version, supported, edition: detected };
      return supported ? result : { ...result, message: `${label} ${version} is older than OpenChamber supports (${edition.minimum})` };
    },
    ownerElsewhere: result => owner(result, edition, GITEA_EDITIONS.gitea, GITEA_EDITIONS.forgejo),
    normalizeSshUrl: value => normalizeSshUrl(value, { label }), parseSshUrl,
  });
  const service = forgeSession(id, session => {
    const origin = session.instance;
    const options: GiteaResourceOptions = { origin,
      client: createClient({ origin, token: accounts.tokenFor(session), ...client }),
      provider: id, providerLabel: label, sshUrl: accounts.sshUrlFor(session),
    };
    if (resolveRepos) options.resolveRepos = resolveRepos;
    return createResourceService(options);
  });
  const standard = createStandardMutations(descriptor);
  const selector = (source: Parameters<Resources['readChangeRequestPatch']>[0]['sourceRepo']) =>
    source ? { owner: source.owner, name: source.repo } : undefined;
  const resources = Object.freeze<Resources>({
    changeRequestStatus: ({ session, directory, branch, remote }) => service(session).changeRequestStatus(directory, branch, remote),
    listChangeRequests: ({ session, directory, page, query, state, people, labels, remote }) =>
      service(session).listChangeRequests(directory, { page, query, state, people, labels, remote }),
    listIssues: ({ session, directory, page, query, state, people, labels, remote }) =>
      service(session).listIssues(directory, { page, query, state, people, labels, remote }),
    changeRequestContext({ session, directory, number, includeDiff, includeCIDetails, includeTimeline, includeReferences, project, remote, context }) {
      const options = { includeDiff, includeCIDetails, includeTimeline, includeReferences, project, remote, linked: context?.linked };
      return service(session).changeRequestContext(directory, number, options);
    },
    reviewState: ({ session, directory, number, project, remote }) => service(session).reviewState(directory, number, project, remote),
    getIssue: ({ session, directory, number, project, remote, context, includeReferences }) =>
      service(session).getIssue(directory, number, project, remote, { linked: context?.linked, includeReferences: Boolean(includeReferences) }),
    issueComments: ({ session, directory, number, project, remote, context }) =>
      service(session).issueComments(directory, number, project, remote, { linked: context?.linked }),
    projectUpstream: ({ session, directory, remote }) => service(session).projectUpstream(directory, remote),
    projectBranches: ({ session, directory, project, remote }) => service(session).projectBranches(directory, project, remote),
    listLabels: ({ session, directory, project, remote }) => service(session).listLabels(directory, project, remote),
    listReviewerCandidates: ({ session, directory, project, remote, role }) =>
      service(session).listReviewerCandidates(directory, project, remote, role ? { role } : {}),
    readChangeRequestPatch: ({ session, directory, number, sourceRepo, remote, linked }) =>
      service(session).changeRequestPatch(directory, number, { project: selector(sourceRepo), remote, linked }),
    readChangeRequestFile: ({ session, directory, number, sourceRepo, remote, path, previousPath, status, binary, linked }) =>
      service(session).changeRequestFileContents(directory, number, { project: selector(sourceRepo), remote, path, previousPath, status, binary, linked }),
    liveSummaries: ({ session, refs, issueRefs }) => service(session).liveSummaries({ refs, issueRefs }),
    referencesAcross({ body, validateReadContext }) {
      const input = readReferencesAcrossRequest(body, id);
      if (!input) throw Object.assign(new Error('Invalid references request; at most 100 unique contexts are allowed'), { status: 400 });
      return readReferencesAcross({ input, providerId: id, validateReadContext,
        resolveService: async ({ instance, accountId }) => service(await accounts.auth.resolveAccount({ instance, accountId })),
        async onFolderFailure(cause, identity) {
          const failure = readFailure(cause);
          if (failure.upstreamStatus !== 401 || failure.sourceControlAccountUnavailable) return;
          const { instance, accountId } = failure.sourceControlIdentity ?? identity;
          await accounts.auth.invalidateAccount({ instance, accountId, persisted: failure.sourceControlPersistedAccount !== false });
        },
      });
    },
    async readChangeRequestHead({ session, directory, remote, number }) {
      return head(await service(session).findChangeRequest(directory, number, null, remote), label, null);
    },
    async resolveChangeRequestSource(args) {
      const { context, project: { owner, name }, session, number } = args;
      return head(await service(session).findChangeRequest(context.directory, number, { owner, name }, context.primaryRemote), label, args);
    },
  });
  const mutations = Object.freeze<Write>({
    routes: standard.routes, prepare: request => prepare(standard, label, request),
    classifyError: classifyNotAppliedMutationError,
    resolveTarget: step => target(service(step.session), step),
    perform: step => write(service(step.session), step, false),
    reconcile: step => write(service(step.session), step, true),
  });
  return Object.freeze({ descriptor, classifyFailure: classifyGiteaFailure, auth: accounts.auth,
    transport: Object.freeze({ readCredential: accounts.readCredential }), resources, mutations });
};

export const createProvider: Api['createProvider'] = ({ descriptor = giteaDescriptor, execFile, readFile, cliTimeoutMs, ...options }) =>
  createGiteaFamilyProvider({ ...options, descriptor, edition: GITEA_EDITIONS.gitea, cli: createGtCli({ execFile, readFile, timeoutMs: cliTimeoutMs }) });
