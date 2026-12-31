import { binding } from '../../native.js';
import { fetchWithTimeout, GitLabRequestError } from './network.js';
import type { GitLabOAuthOptions } from '../../../contracts/lib/gitlab/device-flow.js';
export type * from '../../../contracts/lib/gitlab/device-flow.js';
type Api = typeof import('../../../contracts/lib/gitlab/device-flow.js');
const clientId = binding<{
  (origin: string): ReturnType<Api['defaultGitLabClientId']>;
  (origin: string, stored: unknown): string;
}>('forges.labId');
const decode = binding<<T>(action: string, status: number, ok: boolean, data: unknown, error: typeof GitLabRequestError, marker?: string | null) => T>('forges.device');
const probe = binding<(confirmed: boolean, response: Response | undefined, payload: unknown, cli: boolean, error: typeof GitLabRequestError,
  id: string, skip: boolean) => Awaited<ReturnType<Api['probeGitLabAuth']>>>('forges.deviceProbe');
export const defaultGitLabClientId: Api['defaultGitLabClientId'] = origin => clientId(origin);
export const resolveGitLabClientId: Api['resolveGitLabClientId'] = async (origin, read) =>
  process.env.OPENCHAMBER_GITLAB_CLIENT_ID?.trim() || clientId(origin, (await read?.())?.gitlabClientId);
function post(options: GitLabOAuthOptions, endpoint: string, fields: { scope: string } |
  { device_code: string; grant_type: string } | { refresh_token: string; grant_type: string }) {
  const body = new URLSearchParams();
  for (const [key, value] of Object.entries({ client_id: options.clientId, ...fields })) {
    if (typeof value === 'string' && value) body.append(key, value);
  }
  return fetchWithTimeout(options.fetch ?? fetch, `${options.origin}/oauth/${endpoint}`, {
    method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body,
  }, options.timeoutMs);
}
async function json(response: Response) {
  try { return await response.json(); } catch { return null; }
}
function unreachable(error: unknown): never {
  const message = error && typeof error === 'object' && 'message' in error && error.message;
  throw new GitLabRequestError('unreachable', message || 'GitLab instance is unreachable');
}
export const confirmGitLabInstance: Api['confirmGitLabInstance'] = async ({ origin, fetch: send = fetch, timeoutMs }) => {
  const response = await fetchWithTimeout(send, `${origin}/api/v4/version`, { headers: { Accept: 'application/json' } }, timeoutMs).catch(unreachable);
  const payload = response.status === 429 || response.status >= 500 ? null : await json(response);
  return decode<boolean>('confirm', response.status, response.ok, payload, GitLabRequestError, response.headers.get('x-gitlab-meta'));
};
const authorize = (options: GitLabOAuthOptions) => post(options, 'authorize_device', { scope: 'api' });
export const probeGitLabAuth: Api['probeGitLabAuth'] = async options => {
  const confirmed = await confirmGitLabInstance(options);
  const { glabAvailable = false, clientId, noDeviceGrant = false } = options;
  const response = confirmed && clientId && !noDeviceGrant ? await authorize(options).catch(unreachable) : undefined;
  return probe(confirmed, response, response && await json(response), glabAvailable, GitLabRequestError, clientId, noDeviceGrant);
};
async function read<T>(action: string, pending: Promise<Response>): Promise<T> {
  const response = await pending;
  return decode<T>(action, response.status, response.ok, await json(response), GitLabRequestError);
}
export const startGitLabDeviceFlow: Api['startGitLabDeviceFlow'] = options => read('start', authorize(options));
export const exchangeGitLabDeviceCode: Api['exchangeGitLabDeviceCode'] = options =>
  read('exchange', post(options, 'token', { device_code: options.deviceCode, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' }));
export const refreshGitLabAccessToken: Api['refreshGitLabAccessToken'] = options =>
  read('refresh', post(options, 'token', { refresh_token: options.refreshToken, grant_type: 'refresh_token' }));
