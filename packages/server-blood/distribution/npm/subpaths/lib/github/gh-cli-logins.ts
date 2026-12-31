import { binding } from '../../native.js';
import { ghConfigStamp, getGhCliToken } from './gh-cli-credential.js';
import { storedGhLogins } from './host-trust.js';

type API = typeof import('../../../contracts/lib/github/gh-cli-logins.js');
type Options = Parameters<API['readGhCliLogins']>[1];
type Profiles = Awaited<ReturnType<API['readGhCliLogins']>>;
type Entry = Profiles[number] | null;
type Cache = { stamp: string; at: number; complete: boolean; promise: Promise<{ logins: Profiles; error: unknown }> };
interface Failure { error: unknown }
const fresh = binding<(cache: Cache, stamp: string, profiles: boolean, now: number) => boolean>('ghc.fresh');
const identify = binding<(data: unknown, selector: string | null) => Entry>('ghc.login');
const identities = binding<(entries: Entry[]) => Profiles>('ghc.identities');
const cache = new Map<string, Cache>();

async function load(host: string | null | undefined, { createOctokit }: Options) {
  const key = host?.trim().toLowerCase() || 'github.com';
  const stamp = await ghConfigStamp();
  const prior = cache.get(key);
  if (prior && fresh(prior, stamp, true, Date.now())) return prior.promise;
  const failure: Failure = { error: null };
  async function profile(selector: string | null) {
    const token = await getGhCliToken(key, selector);
    if (!token) return null;
    try {
      const client = await createOctokit(token, '', key);
      return identify((await client.rest.users.getAuthenticated())?.data, selector);
    } catch (cause) {
      if (!(cause && typeof cause === 'object' && 'status' in cause && cause.status === 401)) failure.error ??= cause;
      return null;
    }
  }
  async function resolve() {
    const { logins } = storedGhLogins(key);
    const primary = await profile(null);
    const selectors = logins.filter(name => name.toLowerCase() !== primary?.login.toLowerCase());
    const entries = [primary, ...await Promise.all(selectors.map(profile))];
    record.complete = entries.every(Boolean);
    if (failure.error && cache.get(key) === record) cache.delete(key);
    return { logins: identities(entries), error: failure.error };
  }
  const record: Cache = { stamp, at: Date.now(), complete: false, promise: resolve().catch(cause => {
    if (cache.get(key) === record) cache.delete(key);
    throw cause;
  }) };
  cache.set(key, record);
  return record.promise;
}
export const readGhCliLogins: API['readGhCliLogins'] = async (host, options) => (await load(host, options)).logins;
export const findGhCliLogin: API['findGhCliLogin'] = async (_host, account, options) => {
  const match = /^([^#]+)#cli:(\d+)$/.exec(account ?? '');
  if (!match || !Number(match[2])) return null;
  const { logins, error } = await load(match[1], options);
  const entry = logins.find(item => item.id === Number(match[2]));
  if (!entry && error) throw error;
  return entry ?? null;
};
export const getGhCliLoginToken: API['getGhCliLoginToken'] = (host, entry) => getGhCliToken(host, entry.selector);
