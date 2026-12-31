import { isRecord } from '../shared/object-guards.js';
import type * as API from '../../../contracts/lib/linear/auth-status.js';
export const storeLinearAuthorization: typeof API.storeLinearAuthorization = async ({ fetchLinearIdentity, setLinearAuth }, result) => {
  const { accessToken, refreshToken, tokenType, expiresAt, scope } = result;
  let identity;
  try { identity = await fetchLinearIdentity(accessToken); }
  catch (error) { console.error('Failed to load Linear identity after OAuth:', error); }
  return setLinearAuth({ accessToken, refreshToken, tokenType, expiresAt, scope,
    user: identity?.user ?? null, organization: identity?.organization ?? null });
};
export const readLinearAuthStatus: typeof API.readLinearAuthStatus = async libraries => {
  const { pollAuthorizationBroker, completeAuthorizationBroker, getValidLinearAccessToken, getLinearAuth,
    clearLinearAuth, setLinearAuth, fetchLinearIdentity, toLinearPublicStatus, getLinearAuthWorkspaces } = libraries;
  try {
    const authorization = await pollAuthorizationBroker();
    if (authorization) {
      await storeLinearAuthorization(libraries, authorization);
      await completeAuthorizationBroker(authorization.brokerReceipt).catch(error => console.warn('Failed to acknowledge Linear authorization broker result:', error));
    }
  } catch (error) { console.error('Failed to complete Linear authorization through broker:', error); }
  const accessToken = await getValidLinearAccessToken();
  if (!accessToken) return { connected: false };
  const current = getLinearAuth();
  try {
    const { user, organization } = await fetchLinearIdentity(accessToken);
    const auth = setLinearAuth({ accessToken, refreshToken: current?.refreshToken, tokenType: current?.tokenType,
      expiresAt: current?.expiresAt, scope: current?.scope, user, organization, workspaceId: current?.workspaceId }, { activate: false });
    return toLinearPublicStatus(auth, getLinearAuthWorkspaces());
  } catch (error) {
    if (isRecord(error) && error.status === 401) {
      clearLinearAuth(current?.workspaceId);
      const fallback = getLinearAuth();
      return fallback ? toLinearPublicStatus(fallback, getLinearAuthWorkspaces()) : { connected: false };
    }
    if (!current) throw error;
    return toLinearPublicStatus(current, getLinearAuthWorkspaces());
  }
};
export const disconnectCurrentLinearWorkspace: typeof API.disconnectCurrentLinearWorkspace = async ({ getLinearAuth, revokeToken, clearLinearAuth }) => {
  const auth = getLinearAuth();
  const token = auth?.refreshToken || auth?.accessToken;
  if (token) await revokeToken(token, auth?.refreshToken ? 'refresh_token' : 'access_token');
  return clearLinearAuth(auth?.workspaceId);
};
