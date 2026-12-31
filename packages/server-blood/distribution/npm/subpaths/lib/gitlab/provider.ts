import { forgeSession } from '../../forge-session.js';
import { labAuth, type CreateProvider, type Provider } from '../../lab-auth.js';
import { binding } from '../../native.js';
import { digestMutationInput } from '../source-control/mutation-executor.js';
import { reviewDraftEntries } from '../source-control/review-position.js';
import { changeRequestWriteEntries } from './change-request-writes.js';
import { createGitLabClient, createGitLabDownloader } from './client.js';
import { gitlabDescriptor } from './descriptor.js';
import { classifyGitLabFailure } from './network.js';
import { createGitLabResourceService } from './resources.js';
import { reviewDismissalEntries } from './review-dismiss-mutation.js';
import { projectResolverFor } from './ssh-address.js';
import { isString } from './validation.js';
export type { GitLabProviderOptions } from '../../../contracts/lib/gitlab/provider.js';
type Write = Provider['mutations'];
type Reads = Provider['resources'];
type Service = ReturnType<typeof createGitLabResourceService>;
type Prepare = Parameters<Write['prepare']>[0];
type Resolve = Parameters<Write['resolveTarget']>[0];
type Route = Prepare['route'];
type Routes = Record<Route, string>;
type Head = 'readChangeRequestHead' | 'resolveChangeRequestSource';
const head = binding<<K extends Head>(request: Awaited<ReturnType<Service['changeRequestContext']>>['changeRequest'],
  args: Parameters<Reads[K]>[0], source: boolean) => Awaited<ReturnType<Reads[K]>>>('forges.labHead');
const selector = (source: Parameters<Reads['readChangeRequestFile']>[0]['sourceRepo']) =>
  source ? { owner: source.owner, name: source.repo } : undefined;
const invalid = (message: string) => Object.assign(new Error(message), { code: 'INVALID_SOURCE_CONTROL_MUTATION_CONTEXT', status: 400 });
const comment = binding<(descriptor: Provider['descriptor'], value: Prepare['input'][string] | undefined, required: boolean) => string>('forges.labComment');
function extraEntries(descriptor: Provider['descriptor']) {
  const drafts = reviewDraftEntries<string>({ commentText: (value, required) => comment(descriptor, value, required),
    fail: message => { throw invalid(message); } });
  return { ...changeRequestWriteEntries(value => isString(value) ? value.trim() : '', invalid),
    ...drafts, ...reviewDismissalEntries(drafts['/pr/review/discard'], invalid) };
}
type Extra = ReturnType<typeof extraEntries>;
declare const prepare: Write['prepare'];
const routes = binding<(entries: Extra) => Routes>('forges.labRoutes');
const normalize = binding<<K extends Route>(descriptor: Provider['descriptor'], step: Prepare & { route: K }, map: Routes,
  entries: Extra) => ReturnType<typeof prepare<K>>['input']>('forges.labNormalize');
const projectResult = async (value: ReturnType<Service['mergeChangeRequest']>, merge: boolean) => {
  const result = await value;
  return merge ? { merged: result.merged } : {};
};
const dispatch = binding<<K extends 'perform' | 'reconcile'>(step: Parameters<Write[K]>[0], mode: K, map: Routes,
  entries: Extra, get: (session: Resolve['session']) => Service, project: typeof projectResult) => ReturnType<Write[K]>>('forges.labDispatch');
const create = (step: Resolve): step is Extract<Resolve, { kind: 'change-request-create' }> => step.kind === 'change-request-create';
export const createProvider: CreateProvider = options => {
  const { descriptor = gitlabDescriptor, createClient = createGitLabClient, createDownloader = createGitLabDownloader,
    createResourceService = createGitLabResourceService, resolveProjects } = options;
  const { auth, transport, tokens } = labAuth(options, descriptor);
  const service = forgeSession(descriptor.id, (session, canonicalReads) => {
    const { instance: origin, providerUserId, secretKind } = session;
    const config: Parameters<typeof createClient>[0] = { origin, token: tokens.get(session), tokenType: secretKind === 'pat' ? 'token' : 'oauth' };
    return createResourceService({ origin, client: createClient(config), download: createDownloader(config),
      canonicalReads, providerUserId, resolveProjects: projectResolverFor(session, resolveProjects) });
  });
  const extra = extraEntries(descriptor);
  const map = routes(extra);
  const mutations = Object.freeze<Write>({
    routes: Object.freeze(Object.keys(map)),
    prepare(step) {
      const { actor, credential, route } = step;
      const input = normalize(descriptor, step, map, extra);
      const kind = map[route];
      return { kind, input, digest: target => digestMutationInput({ kind, actor, credential, target, ...input.digest }) };
    },
    resolveTarget(step) {
      const api = service(step.session);
      if (create(step)) return api.resolveCreateMutation(step.context, step.context.target, step.input);
      const { context, replayOf, kind } = step;
      if (replayOf) return { providerTarget: { projectId: replayOf.target.project.id, number: replayOf.target.number }, target: replayOf.target };
      return kind.startsWith('issue-') ? api.resolveIssueMutation(context, context.target) : api.resolveChangeRequestMutation(context, context.target);
    },
    perform: step => dispatch(step, 'perform', map, extra, service, projectResult),
    reconcile: step => dispatch(step, 'reconcile', map, extra, service, projectResult),
  });
  const resources = Object.freeze<Reads>({
    changeRequestStatus: ({ session, directory, branch, remote }) => service(session).changeRequestStatus(directory, branch, remote),
    listChangeRequests: ({ session, directory, page, query, state, people, labels, remote }) =>
      service(session).listChangeRequests(directory, { page, query, state, people, labels, remote }),
    reviewState: ({ session, directory, number, project, remote }) => service(session).reviewState(directory, number, project, remote),
    changeRequestContext: ({ session, context, directory, number, project, remote, includeDiff, includeCIDetails, includeTimeline, includeReferences }) =>
      service(session).changeRequestContext(directory, number, { includeDiff, includeCIDetails, includeTimeline, includeReferences,
        project, remote, constrainToPrimary: true, linked: context?.linked }),
    listIssues: ({ session, directory, page, query, state, people, labels, remote }) =>
      service(session).listIssues(directory, { page, query, state, people, labels, remote }),
    getIssue: ({ session, context, directory, number, project, remote, includeReferences }) =>
      service(session).getIssue(directory, number, project, remote, { linked: context?.linked, includeReferences: Boolean(includeReferences) }),
    issueComments: ({ session, context, directory, number, project, remote }) =>
      service(session).issueComments(directory, number, project, remote, { linked: context?.linked }),
    projectUpstream: ({ session, directory, remote }) => service(session).projectUpstream(directory, remote),
    projectBranches: ({ session, directory, project, remote }) => service(session).projectBranches(directory, project, remote),
    listLabels: ({ session, directory, project, remote }) => service(session).listLabels(directory, project, remote),
    listReviewerCandidates: ({ session, directory, project, remote, role }) => role
      ? service(session).listReviewerCandidates(directory, project, remote, role) : service(session).listReviewerCandidates(directory, project, remote),
    readUpload: ({ session, context, directory, project, remote, secret, filename, range, signal }) =>
      service(session).readUpload(directory, project, remote, { secret, filename, range, signal, linked: context?.linked }),
    readChangeRequestPatch: ({ session, directory, number, sourceRepo, remote, linked }) =>
      service(session).changeRequestPatch(directory, number, { project: selector(sourceRepo), remote, linked }),
    readChangeRequestFile: ({ session, directory, number, sourceRepo, remote, path, previousPath, status, binary, linked }) =>
      service(session).changeRequestFileContents(directory, number, { project: selector(sourceRepo), remote, path, previousPath, status, binary, linked }),
    liveSummaries: ({ session, refs, issueRefs, details }) => service(session, false).liveSummaries({ refs, issueRefs, details }),
    async readChangeRequestHead(args) {
      const { session, directory, number, remote } = args;
      const { changeRequest } = await service(session).changeRequestContext(directory, number, { remote, constrainToPrimary: true });
      return head<'readChangeRequestHead'>(changeRequest, args, false);
    },
    async resolveChangeRequestSource(args) {
      const { session, context, project: { owner, name }, number } = args;
      const { changeRequest } = await service(session).changeRequestContext(context.directory, number,
        { project: { owner, name }, remote: context.primaryRemote, constrainToPrimary: true });
      return head<'resolveChangeRequestSource'>(changeRequest, args, true);
    },
  });
  return Object.freeze({ descriptor, classifyFailure: classifyGitLabFailure, auth, transport, resources, mutations });
};
