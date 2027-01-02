import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { binding } from '../../native.js';
import { ghConfigDir } from './gh-config.js';

type API = typeof import('../../../contracts/lib/github/gh-cli-credential.js');
type Answer = Awaited<ReturnType<API['readGhCliToken']>>;
type Cache = { stamp: string; at: number; token: string | null };
const fresh = binding<(entry: Cache, stamp: string, profiles: boolean, now: number) => boolean>('ghc.fresh');
const answers = new Map<string, Cache>();
const pending = new Map<string, { stamp: string; promise: Promise<Answer> }>();
const run = promisify(execFile);
const instance = (host?: string | null) => host?.trim().toLowerCase() || 'github.com';

export async function ghConfigStamp() {
  const dir = ghConfigDir();
  try {
    const { mtimeMs, size, ino } = await stat(join(dir, 'hosts.yml'));
    return `${dir}|${mtimeMs}:${size}:${ino}`;
  } catch { return `${dir}|missing`; }
}
async function lookup(host: string, user: string): Promise<Answer> {
  const args = user ? ['auth', 'token', '--user', user] : ['auth', 'token'];
  try {
    const { stdout } = await run('gh', args, {
      env: { ...process.env, GH_HOST: host }, timeout: 5000, windowsHide: true, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
    });
    return { answered: true, missing: false, token: stdout.trim() || null };
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
    return { answered: Number.isInteger(code), missing: code === 'ENOENT', token: null };
  }
}
export const readGhCliToken: API['readGhCliToken'] = async (host, login) => {
  const user = String(login ?? '').trim();
  const normalized = instance(host);
  const key = `${normalized}\n${user.toLowerCase()}`;
  const stamp = await ghConfigStamp();
  const cached = answers.get(key);
  const at = Date.now();
  if (cached && fresh(cached, stamp, false, at)) return { token: cached.token, answered: true, missing: false };
  const job = pending.get(key);
  if (job?.stamp === stamp) return job.promise;
  const promise = lookup(normalized, user);
  pending.set(key, { stamp, promise });
  try {
    const answer = await promise;
    if (answer.answered) answers.set(key, { at, stamp, token: answer.token });
    else answers.delete(key);
    return answer;
  } finally { if (pending.get(key)?.promise === promise) pending.delete(key); }
};
export const getGhCliToken: API['getGhCliToken'] = async (host, login) => (await readGhCliToken(host, login)).token;
export const forgetGhCliToken: API['forgetGhCliToken'] = (host, token) => {
  const prefix = `${instance(host)}\n`;
  for (const [key, entry] of answers) if (key.startsWith(prefix) && entry.token === token) answers.delete(key);
};
