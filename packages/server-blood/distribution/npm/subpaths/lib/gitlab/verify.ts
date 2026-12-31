import { binding } from '../../native.js';
import { fetchWithTimeout, GitLabRequestError } from './network.js';
import { parseGitLabUser } from './user.js';
import type { GitLabTokenVerificationOptions } from '../../../contracts/lib/gitlab/verify.js';
export type { GitLabTokenVerificationOptions };
const statusKind = binding<(status: number, lab: boolean) => keyof typeof messages>('forges.status');
const messages = {
  'invalid-token': 'GitLab token is invalid',
  unavailable: 'GitLab token verification is forbidden',
  'temporarily-unavailable': 'GitLab is temporarily unavailable',
  'provider-error': 'Failed to verify GitLab token',
};
export async function verifyGitLabToken({ origin, token, fetch: fetchImpl = fetch, timeoutMs }: GitLabTokenVerificationOptions) {
  let response;
  try {
    response = await fetchWithTimeout(fetchImpl, `${origin}/api/v4/user`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
    }, timeoutMs);
  } catch (error) {
    const message = error && typeof error === 'object' && 'message' in error && error.message;
    throw new GitLabRequestError('unreachable', message || 'GitLab instance is unreachable');
  }
  if (!response.ok) {
    const kind = statusKind(response.status, true);
    throw new GitLabRequestError(kind, messages[kind], response.status);
  }
  return parseGitLabUser(await response.json());
}
