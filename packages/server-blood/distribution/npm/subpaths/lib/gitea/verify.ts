import { binding } from '../../native.js';
import { createGiteaClient, GiteaRequestError } from './client.js';
import type { GiteaVerificationOptions, GiteaUser } from '../../../contracts/lib/gitea/verify.js';
export type { GiteaVerificationOptions, GiteaUser };
const account = binding<(payload: unknown) => GiteaUser | null>('forges.user');
const version = binding<(value: string) => { version: string; supported: boolean; edition: string }>('forges.version');
export const isForgejoVersion = (value: string | null | undefined) => typeof value === 'string' && version(value).edition === 'forgejo';

export async function probeGiteaVersion({ origin, token, fetch, timeoutMs, label = 'Gitea' }: GiteaVerificationOptions) {
  async function probe(namespace: string | null) {
    const read = (credential: string | null) =>
      createGiteaClient({ origin, token: credential, fetch, timeoutMs, label, namespace }).get('/version');
    let payload;
    try { payload = await read(null); }
    catch (error) {
      if (!error || typeof error !== 'object' || !('status' in error) || (error.status !== 401 && error.status !== 403)) throw error;
      if (!token) return null;
      payload = await read(token);
    }
    if (!payload || typeof payload !== 'object' || !('version' in payload) || typeof payload.version !== 'string') {
      throw new GiteaRequestError('provider-error', `The instance did not answer as ${label}`);
    }
    return version(payload.version);
  }
  const primary = await probe(null);
  if (!primary) return { version: null, supported: true, edition: null };
  if (primary.edition === 'forgejo') return primary;
  const own = await probe('forgejo').catch(() => null);
  return own ? { ...own, edition: 'forgejo' } : primary;
}
export async function verifyGiteaToken({ origin, token, fetch, timeoutMs, label = 'Gitea' }: GiteaVerificationOptions) {
  const user = account(await createGiteaClient({ origin, token, fetch, timeoutMs, label }).get('/user'));
  if (!user) throw new GiteaRequestError('provider-error', `Invalid ${label} user response`);
  return user;
}
