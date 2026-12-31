import { binding } from '../../native.js';
import { createGerritClient, GerritRequestError, type GerritClientOptions } from './client.js';
type User = Awaited<ReturnType<typeof import('../../../contracts/lib/gerrit/verify.js').verifyGerritCredentials>>;
const account = binding<(payload: unknown, gerrit: boolean) => User | null | undefined>('forges.user');
const version = binding<(value: string, gerrit: boolean) => { version: string; supported: boolean }>('forges.version');
function invalid(code: string, error: string) {
  return Object.assign(new Error(error), { sourceControlResponse: { status: 400, body: { error, code } } });
}
export async function probeGerritVersion({ origin, login, password, fetch, timeoutMs }: GerritClientOptions) {
  const read = (credentials: Partial<GerritClientOptions>) =>
    createGerritClient({ origin, fetch, timeoutMs, ...credentials }).get('/config/server/version');
  let payload;
  try { payload = await read({}); }
  catch (error) {
    if (!error || typeof error !== 'object' || !('status' in error) || (error.status !== 401 && error.status !== 403)) throw error;
    if (!login || !password) return { version: null, supported: true };
    payload = await read({ login, password });
  }
  if (typeof payload !== 'string' || !payload.trim()) throw new GerritRequestError('provider-error', 'The instance did not answer as Gerrit');
  return version(payload, true);
}
export async function verifyGerritCredentials({ origin, login, password, fetch, timeoutMs }: GerritClientOptions) {
  if (typeof login !== 'string' || !login.trim()) throw invalid('GERRIT_USERNAME_REQUIRED', 'A Gerrit username is required');
  if (typeof password !== 'string' || !password) throw invalid('GERRIT_PASSWORD_REQUIRED', 'A Gerrit HTTP password is required');
  const client = createGerritClient({ origin, login: login.trim(), password, fetch, timeoutMs });
  const user = account(await client.get('/accounts/self'), true);
  if (user === null) throw new GerritRequestError('provider-error', 'Invalid Gerrit account response');
  if (!user) throw invalid('GERRIT_ACCOUNT_WITHOUT_USERNAME', 'This Gerrit account has no username for Git over HTTP');
  return user;
}
