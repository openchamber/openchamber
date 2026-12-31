import { binding } from '../../native.js';
import { getLinearAuth, getLinearAuthByWorkspaceId, clearLinearAuth, setLinearAuth, isLinearAccessTokenStale } from './auth.js';
import { refreshAccessToken } from './oauth.js';
import { isPlainObject, readTrimmedString } from './parse.js';
import type * as API from '../../../contracts/lib/linear/client.js';
export type { LinearGraphqlVariables } from '../../../contracts/lib/linear/client.js';

const viewer = binding<(data: Awaited<ReturnType<typeof API.fetchLinearGraphql>>) => Awaited<ReturnType<typeof API.fetchLinearIdentity>> | null>('linear.viewer');
const problem = binding<(errors: readonly unknown[]) => { message: string; status: number; userError: boolean }>('linear.problem');
class LinearApiError extends Error {
  constructor(message: string, public status: number, public userError = false) {
    super(message);
    this.name = 'LinearApiError';
  }
}
export const fetchLinearGraphql: typeof API.fetchLinearGraphql = async (accessToken, query, variables) => {
  const token = readTrimmedString(accessToken);
  if (!token) throw new LinearApiError('Linear is not connected', 401);
  const response = await fetch('https://api.linear.app/graphql', {
    method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`, 'public-file-urls-expire-in': '3600' },
    body: JSON.stringify(isPlainObject(variables) ? { query, variables } : { query }),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (response.status === 401) throw new LinearApiError('Linear token expired or revoked', 401);
  if (!response.ok) throw new LinearApiError(`Linear GraphQL request failed (${response.status})`, response.status);
  if (!isPlainObject(payload)) throw new LinearApiError('Linear GraphQL response was not JSON', 502);
  if (isPlainObject(payload.data)) return payload.data;
  const { message, status, userError } = problem(Array.isArray(payload.errors) ? payload.errors : []);
  throw new LinearApiError(message, status, userError);
};
export const fetchLinearIdentity: typeof API.fetchLinearIdentity = async token => {
  const result = viewer(await fetchLinearGraphql(token, '{ viewer { id name displayName email avatarUrl } organization { id name urlKey } }'));
  if (!result) throw new LinearApiError('Linear GraphQL response did not include a viewer', 502);
  return result;
};
const refreshing = new Map<string, Promise<string | null>>();
export const getValidLinearAccessToken: typeof API.getValidLinearAccessToken = async id => {
  const auth = id ? getLinearAuthByWorkspaceId(id) : getLinearAuth();
  if (!auth?.accessToken) return null;
  if (!isLinearAccessTokenStale(auth.expiresAt)) return auth.accessToken;
  const { workspaceId, refreshToken, user, organization } = auth;
  if (!refreshToken) { clearLinearAuth(workspaceId); return null; }
  const pending = refreshing.get(workspaceId);
  if (pending) return pending;
  const next = refreshAccessToken(refreshToken).then(tokens => setLinearAuth({
    ...tokens, refreshToken: tokens.refreshToken || refreshToken, scope: tokens.scope || auth.scope, workspaceId, user, organization,
  }, { activate: false }).accessToken).catch(error => {
    if (error?.code !== 'INVALID_GRANT' && error?.status !== 400 && error?.status !== 401) throw error;
    clearLinearAuth(workspaceId);
    return null;
  }).finally(() => refreshing.delete(workspaceId));
  refreshing.set(workspaceId, next);
  return next;
};
