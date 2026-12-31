import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { binding } from '../../native.js';
import { openChamberDataDir } from '../shared/data-dir.js';
import { createSourceControlAuthStore } from '../source-control/auth-storage.js';
import { ghConfigDir } from './gh-config.js';

type Host = string | null | undefined;
type Answers = { trusted: boolean; stored: boolean; hosts: string[]; logins: { active: string | null; logins: string[] } };
const inspect = binding<<K extends keyof Answers>(doc: unknown, host: Host, env: Host, mode: K) => Answers[K]>('ghc.hosts');
const configured = () => {
  try { return parse(readFileSync(join(ghConfigDir(), 'hosts.yml'), 'utf8')); } catch { return null; }
};
function query<K extends keyof Answers>(mode: K, host?: Host) {
  return inspect(configured(), host, process.env.GH_HOST, mode);
}
export const isTrustedGitHubHost = (host?: Host) => inspect(null, host, process.env.GH_HOST, 'trusted') || query('stored', host);
export const hasStoredGhLogin = (host?: Host) => query('stored', host);
export const listTrustedGitHubHosts = () => query('hosts');
export const storedGhLogins = (host?: Host) => query('logins', host);
export function storedGhLoginUser(host?: Host) {
  const { active } = storedGhLogins(host);
  return active == null ? null : { id: 0, login: active };
}
export async function isTrustedGitHubHostOrStored(host?: Host) {
  const key = String(host ?? '').trim().toLowerCase();
  if (isTrustedGitHubHost(key)) return true;
  const store = createSourceControlAuthStore({ filePath: join(openChamberDataDir(), 'source-control-auth.json') });
  return (await store.github.readInstance(key))?.accounts?.length > 0;
}
