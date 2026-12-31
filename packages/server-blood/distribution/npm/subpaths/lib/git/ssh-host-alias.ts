import { spawn } from 'node:child_process';
import { binding } from '../../native.js';
import { isString } from '../shared/guards.js';

type Host = { hostname: string | null } | null;
type Reader = (host: string, user: string) => Host | Promise<Host>;
type Reach = (host: string, name: string, user: string | null) => Promise<boolean>;
type Name = (host: string, user: string | null) => Promise<string | null>;
type Remote = { fetch: { displayUrl: string }; push: { displayUrl: string } };
const field = binding<{
  (kind: 'login' | 'host', input: string): boolean;
  (kind: 'user' | 'scp' | 'hostname', input: string): string | null;
}>('git.aliasField');
const scp = (text: string) => text.includes('://') ? null : field('scp', text);
export const isSshHostName = (value?: string | null) => isString(value) && field('host', value);
export function sshUserOf(value: string) {
  if (!value.includes('://')) return field('user', value) ?? '';
  try { return decodeURIComponent(new URL(value).username); } catch { return null; }
}

function readHost(host: string, user: string, config?: string) {
  return new Promise<Host>(done => {
    const args = ['-G', ...config ? ['-F', config] : [], ...user ? ['-l', user] : [], host];
    let child;
    try { child = spawn('ssh', args, { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }); }
    catch { done(null); return; }
    let text = '';
    const abort = () => {
      try { child.kill('SIGKILL'); } catch { void 0; }
      clearTimeout(timer);
      done(null);
    };
    const timer = setTimeout(abort, 5000).unref();
    child.stdout.on('data', chunk => {
      if (text.length + chunk.length > 65536) abort();
      else text += chunk;
    });
    child.once('error', () => { clearTimeout(timer); done(null); });
    child.once('close', code => {
      clearTimeout(timer);
      done(code === 0 ? { hostname: field('hostname', text) } : null);
    });
  });
}
export function createSshHostResolver({ configFile, read = (name, user) => readHost(name, user, configFile) }: {
  configFile?: string; read?: Reader;
} = {}) {
  const cache = new Map<string, { until: number; work: Promise<Host> }>();
  return async (host: string | null | undefined, user: string | null = '') => {
    if (!isSshHostName(host) || !isString(user) || (user && !field('login', user))) return null;
    const name = host?.toLowerCase() ?? '';
    const key = `${user}@${name}`;
    const current = cache.get(key);
    if (current && current.until > Date.now()) return current.work;
    if (cache.size >= 256) {
      const oldest = cache.keys().next();
      if (!oldest.done) cache.delete(oldest.value);
    }
    const entry = { until: Infinity, work: Promise.resolve().then(() => read(name, user)).catch(() => null).then(result => {
      entry.until = Date.now() + 60000;
      return result;
    }) };
    cache.set(key, entry);
    return entry.work;
  };
}
const defaultResolver = createSshHostResolver();
export async function sshHostNameOf(host: string | null | undefined, user: string | null = '', resolve = defaultResolver) {
  const name = (await resolve(host, user))?.hostname;
  return name && isSshHostName(name) ? name : null;
}
export async function sshHostReaches(host: string | null | undefined, name: string | null | undefined,
  user: string | null = '', resolve = defaultResolver) {
  return isSshHostName(host) && isSshHostName(name) && (await resolve(host, user))?.hostname === name;
}
export async function sshRemoteUrlsReaching(urls: readonly (string | null | undefined)[], name: string, reaches: Reach = sshHostReaches) {
  const hosts = new Map<string, string>();
  for (const raw of urls) {
    if (!isString(raw)) continue;
    const value = raw.trim();
    let host = scp(value);
    if (!host) {
      const url = URL.parse(value);
      if (url && ['ssh:', 'git+ssh:'].includes(url.protocol)) host = url.hostname.toLowerCase();
    }
    if (host && host !== name) hosts.set(value, host);
  }
  const output = new Set<string>();
  await Promise.all([...hosts].map(async ([value, host]) => {
    if (await reaches(host, name, sshUserOf(value))) output.add(value);
  }));
  return output;
}
export async function scpRemoteReaches(value: string, name: string | null, reaches: Reach = sshHostReaches) {
  const host = scp(value);
  return host !== null && name !== null && reaches(host, name, sshUserOf(value));
}
export async function withSshHostNames<T extends { remotes: Remote[] }>(repository: T, nameOf: Name = sshHostNameOf): Promise<T> {
  if (!repository) return repository;
  const remotes = await Promise.all(repository.remotes.map(async remote => {
    const host = scp(remote.fetch.displayUrl);
    const user = sshUserOf(remote.fetch.displayUrl);
    if (!host || host !== scp(remote.push.displayUrl) || user !== sshUserOf(remote.push.displayUrl)) return remote;
    const sshHostName = await nameOf(host, user);
    return sshHostName && sshHostName !== host ? { ...remote, sshHostName } : remote;
  }));
  return { ...repository, remotes };
}
