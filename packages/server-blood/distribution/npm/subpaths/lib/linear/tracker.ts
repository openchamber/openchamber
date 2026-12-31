import { isRecord } from '../shared/object-guards.js';
import { binding } from '../../native.js';
import { disconnectCurrentLinearWorkspace, readLinearAuthStatus } from './auth-status.js';
import { readTrimmedString as trim } from './parse.js';
import type * as API from '../../../contracts/lib/linear/tracker.js';
import type { TrackerImplementation } from '../trackers/tracker-contract.js';

const issuePath = '^/[^/]+/issue/([A-Za-z][A-Za-z0-9]*-\\d+)(?:/|$)';
export const LINEAR_TRACKER_DESCRIPTOR: typeof API.LINEAR_TRACKER_DESCRIPTOR = Object.freeze({
  id: 'linear', name: 'Linear', authMethods: Object.freeze(['oauth'] as const),
  capabilities: Object.freeze({ multipleAccounts: true, stateUpdate: true, children: true, labels: true,
    priority: true, fields: false, filters: Object.freeze({ people: true, priority: true, saved: false }),
    projectMapping: true, sessionComments: true, comments: false, hostAccess: true }),
  stateFilters: Object.freeze(['open', 'all', 'backlog', 'todo', 'in-progress', 'inReview', 'done', 'canceled', 'duplicate']),
  urlPatterns: Object.freeze([Object.freeze({ host: 'linear.app', path: issuePath })]),
  identifierPattern: '^[A-Za-z][A-Za-z0-9]*-\\d+$',
});
export const linearStateCategory = binding<typeof API.linearStateCategory>('linear.category');
export const linearPriority = binding<typeof API.linearPriority>('linear.priority');
export const linearStatusOfStateFilter = binding<typeof API.linearStatusOfStateFilter>('linear.statusFilter');
export const toTrackerAuthStatus = binding<typeof API.toTrackerAuthStatus>('linear.trackerAuth');
const match = binding<(url: URL | null, path: string) => string | null>('linear.url');
export const matchLinearUrl: typeof API.matchLinearUrl = value => match(URL.parse(trim(value)), issuePath);
type Libraries = Parameters<typeof API.createLinearTracker>[0];
type Source = Awaited<ReturnType<Libraries['listLinearIssues' | 'getLinearIssue' | 'listLinearIssueStates' | 'getLinearIssueSummaries' | 'updateLinearIssue']>>;
const convert = binding<<T>(result: Source, mode: 'list' | 'item' | 'states' | 'live') => T>('linear.trackerResult');
type Result<K extends 'list' | 'get' | 'states' | 'liveSummaries'> = Awaited<ReturnType<TrackerImplementation[K]>>;
const invalid = (message?: string) => Object.assign(new Error(message), { code: 'INVALID', userError: true });
export const createLinearTracker: typeof API.createLinearTracker = libraries => {
  const { getLinearAuth, clearLinearAuth, activateLinearAuth, getLinearAuthWorkspaces, toLinearPublicStatus,
    startAuthorization, listLinearIssues, getLinearIssue, listLinearIssueStates, updateLinearIssue, getLinearIssueSummaries,
    listLinearTeams, mergeLinearMappingView, readStoredLinearMapping, setStoredLinearMapping, getValidLinearAccessToken,
    getLinearSessionCommentsEnabled, setLinearSessionCommentsEnabled, postLinearSessionStatus,
    createLinearSessionStatusRuntime, HOST_LINEAR_API_ORIGIN, revokeToken } = libraries;
  const mapping = (...args: Parameters<typeof mergeLinearMappingView>) => {
    const { defaultProjectPath, teams } = mergeLinearMappingView(...args);
    return { connected: true as const, defaultProjectPath, containers: teams };
  };
  return {
    auth: {
      status: async () => toTrackerAuthStatus(await readLinearAuthStatus(libraries)),
      async start({ origin } = {}) {
        try {
          const { authorizationUrl, expiresIn } = await startAuthorization({ origin: origin === 'desktop' ? origin : 'web' });
          return { authorizationUrl, expiresIn };
        } catch (error) {
          if (!isRecord(error) || error.code !== 'LINEAR_CLIENT_ID_MISSING') throw error;
          throw invalid(error.message === undefined ? undefined : String(error.message));
        }
      },
      disconnect: async () => ({ removed: await disconnectCurrentLinearWorkspace(libraries) }),
      async activate(id) {
        if (!activateLinearAuth(id)) return null;
        const auth = getLinearAuth();
        return toTrackerAuthStatus(auth ? toLinearPublicStatus(auth, getLinearAuthWorkspaces()) : null);
      },
    },
    async list({ query, cursor, state, people, priority, containerId } = {}) {
      const status = linearStatusOfStateFilter(state ?? 'open');
      if (!status) throw invalid(`Unknown state filter: ${state}`);
      return convert<Result<'list'>>(await listLinearIssues({ query, cursor, status, assignee: people, teamId: containerId ?? undefined, priority }), 'list');
    },
    get: async id => convert<Result<'get'>>(await getLinearIssue(id), 'item'),
    updateState: async ({ id, stateId }) => convert<Result<'get'>>(await updateLinearIssue({ id, stateId }), 'item'),
    states: async id => convert<Result<'states'>>(await listLinearIssueStates(id), 'states'),
    liveSummaries: async ids => convert<Result<'liveSummaries'>>(await getLinearIssueSummaries(ids), 'live'),
    matchUrl(url) {
      const identifier = matchLinearUrl(url);
      return identifier ? { identifier } : null;
    },
    mapping: {
      async get() {
        const result = await listLinearTeams();
        return result.connected === false ? { connected: false } : mapping(readStoredLinearMapping(), result.teams);
      },
      async set(input) {
        if (!await getValidLinearAccessToken()) return { connected: false };
        const stored = setStoredLinearMapping({ defaultProjectPath: input?.defaultProjectPath, teamProjectPaths: input?.containerProjectPaths });
        const result = await listLinearTeams();
        return mapping(stored, result.connected === false ? [] : result.teams);
      },
    },
    preferences: {
      get: async () => ({ sessionComments: getLinearSessionCommentsEnabled() }),
      set: async ({ sessionComments }) => ({ sessionComments: await setLinearSessionCommentsEnabled(sessionComments) }),
    },
    sessionStatus: {
      post: ({ kind, sessionId, identifier, sessionOrigin }) => postLinearSessionStatus({ kind, sessionId, issueIdentifier: identifier, sessionOrigin }),
      createRuntime: () => createLinearSessionStatusRuntime(),
    },
    hostAccess: {
      apiOrigin: HOST_LINEAR_API_ORIGIN,
      async account() {
        const auth = getLinearAuth();
        return { connected: !!auth?.accessToken, label: trim(auth?.user?.name) || trim(auth?.user?.displayName) || trim(auth?.organization?.name) };
      },
      async accessToken() { try { return await getValidLinearAccessToken(); } catch { return null; } },
      start: () => startAuthorization({ origin: 'web' }),
      async disconnect() {
        const auth = getLinearAuth();
        const token = auth?.refreshToken || auth?.accessToken;
        if (token) await revokeToken(token, auth?.refreshToken ? 'refresh_token' : 'access_token').catch(() => undefined);
        clearLinearAuth(auth?.workspaceId);
      },
    },
  };
};
export const linearTracker = Object.freeze({
  descriptor: LINEAR_TRACKER_DESCRIPTOR,
  async load() {
    const [api, runtime, sdk] = await Promise.all([import('./index.js'), import('./status-runtime.js'), import('@openchamber/sdk')]);
    return createLinearTracker({ ...api.linearLibraries, ...runtime, HOST_LINEAR_API_ORIGIN: sdk.HOST_LINEAR_API_ORIGIN });
  },
});
