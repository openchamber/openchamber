import { forgeSession } from '../../forge-session.js';
import { binding } from '../../native.js';
import { createPatAccountAuth } from '../source-control/pat-account-auth.js';
import { joinProjectPath } from '../source-control/project-path.js';
import { createStandardMutations } from '../source-control/standard-mutations.js';
import { classifyGerritFailure, createGerritClient } from './client.js';
import { gerritDescriptor } from './descriptor.js';
import { createGerritResourceService, type GerritResourceOptions } from './resources.js';
import { probeGerritVersion, verifyGerritCredentials } from './verify.js';
export type { GerritProviderOptions } from '../../../contracts/lib/gerrit/provider.js';
type Create = typeof import('../../../contracts/lib/gerrit/provider.js').createProvider;
type Provider = ReturnType<Create>;
type Write = Provider['mutations'];
type Reads = Provider['resources'];
type Service = ReturnType<typeof createGerritResourceService>;
type Found = Awaited<ReturnType<Service['findChangeRequest']>>;
type Head = 'readChangeRequestHead' | 'resolveChangeRequestSource';
const head = binding<<K extends Head>(found: Found, args: Parameters<Reads[K]>[0], source: boolean) =>
  Awaited<ReturnType<Reads[K]>>>('forges.gerritHead');
const mutation = binding<{
  (routes: readonly string[]): Write['routes'];
  (standard: ReturnType<typeof createStandardMutations>, step: Parameters<Write['prepare']>[0], mode: 'prepare',
    routes: Write['routes']): ReturnType<Write['prepare']>;
  <K extends 'perform' | 'reconcile'>(service: Service, step: Parameters<Write[K]>[0], mode: K): ReturnType<Write[K]>;
}>('forges.gerritMutation');
const selector = (source: Parameters<Reads['readChangeRequestFile']>[0]['sourceRepo']) =>
  source ? { owner: source.owner, name: source.repo } : undefined;

export const createProvider: Create = ({ descriptor = gerritDescriptor, store, authStore, events,
  fetch: fetchImpl = (url, init) => fetch(url, init), timeoutMs = 15000, createClient = createGerritClient,
  createResourceService = createGerritResourceService, resolveProjects, readLocalRevision, readUpstreamBranch }) => {
  const client = { fetch: fetchImpl, timeoutMs };
  const accounts = createPatAccountAuth({
    descriptor, store: store === undefined && authStore?.section instanceof Function ? authStore.section(gerritDescriptor.id) : store ?? authStore,
    events, classifyFailure: classifyGerritFailure,
    verify: (origin, password, credentials) => verifyGerritCredentials({ origin, login: credentials?.username, password, ...client }),
    async probe(origin, password, credentials) {
      const { version, supported } = await probeGerritVersion({ origin, login: credentials?.username, password, ...client });
      return supported ? { version, supported } : { version, supported, message: `Gerrit ${version} is older than OpenChamber supports (3.8)` };
    },
  });
  const service = forgeSession(descriptor.id, session => {
    const origin = session.instance;
    const options: GerritResourceOptions = { origin,
      client: createClient({ origin, login: accounts.loginFor(session), password: accounts.tokenFor(session), ...client }),
      reviewThreads: descriptor.capabilities.reviewThreads };
    if (resolveProjects) options.resolveProjects = resolveProjects;
    if (readLocalRevision) options.readLocalRevision = readLocalRevision;
    if (readUpstreamBranch) options.readUpstreamBranch = readUpstreamBranch;
    return createResourceService(options);
  });
  const standard = createStandardMutations(descriptor);
  const routes = mutation(standard.routes);
  const mutations = Object.freeze<Write>({
    routes, prepare: step => mutation(standard, step, 'prepare', routes),
    resolveTarget({ session, context, replayOf }) {
      if (!replayOf) return service(session).resolveChangeRequestMutation(context, context.target);
      const { project, number } = replayOf.target;
      return { providerTarget: { project: joinProjectPath(project.owner, project.name), number }, target: replayOf.target };
    },
    perform: step => mutation(service(step.session), step, 'perform'),
    reconcile: step => mutation(service(step.session), step, 'reconcile'),
  });
  const resources = Object.freeze<Reads>({
    changeRequestStatus: ({ session, directory, branch, remote }) => service(session).changeRequestStatus(directory, branch, remote),
    listChangeRequests: ({ session, directory, page, query, state, people, labels, remote }) =>
      service(session).listChangeRequests(directory, { page, query, state, people, labels, remote }),
    reviewState: ({ session, directory, number, project, remote }) => service(session).reviewState(directory, number, project, remote),
    changeRequestContext: ({ session, directory, number, includeDiff, includeTimeline, project, remote, revision, context }) =>
      service(session).changeRequestContext(directory, number, { includeDiff, includeTimeline, project, remote, revision, linked: context?.linked }),
    projectUpstream: ({ session, directory, remote }) => service(session).projectUpstream(directory, remote),
    projectBranches: ({ session, directory, project, remote }) => service(session).projectBranches(directory, project, remote),
    listReviewerCandidates: ({ session, directory, project, remote }) => service(session).listReviewerCandidates(directory, project, remote),
    readChangeRequestPatch: ({ session, directory, number, sourceRepo, remote, revision, linked }) =>
      service(session).changeRequestPatch(directory, number, { project: selector(sourceRepo), remote, revision, linked }),
    readChangeRequestFile: ({ session, directory, number, sourceRepo, remote, path, previousPath, status, revision, binary, linked }) =>
      service(session).changeRequestFileContents(directory, number, { project: selector(sourceRepo), remote, path, previousPath, status, revision, binary, linked }),
    liveSummaries: ({ session, refs, issueRefs }) => {
      const options = { refs, issueRefs };
      return service(session).liveSummaries(options);
    },
    async readChangeRequestHead(args) {
      const { session, directory, number, remote } = args;
      return head<'readChangeRequestHead'>(await service(session).findChangeRequest(directory, number, null, remote), args, false);
    },
    async resolveChangeRequestSource(args) {
      const { session, context, project: { owner, name }, number } = args;
      const found = await service(session).findChangeRequest(context.directory, number, { owner, name }, context.primaryRemote);
      return head<'resolveChangeRequestSource'>(found, args, true);
    },
  });
  return Object.freeze({ descriptor, classifyFailure: classifyGerritFailure, auth: accounts.auth,
    transport: Object.freeze({ readCredential: accounts.readCredential }), resources, mutations });
};
