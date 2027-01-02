import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import type { Json } from '../model.ts';
import type { Answer, Scene, Step } from '../scenes.ts';

export type Provider = 'github' | 'gitlab' | 'gitea' | 'forgejo' | 'gerrit';
export const providers: Provider[] = ['github', 'gitlab', 'gitea', 'forgejo', 'gerrit'];
type World = NonNullable<Scene['world']>;
export type JsonObject = { [key: string]: Json };

export const home = {
  github: { instance: 'github.com', host: 'github.com', id: 'github.com' },
  gitlab: { instance: 'https://gitlab.com', host: 'gitlab.com', id: 'https://gitlab.com' },
  gitea: { instance: 'https://gitea.example.com', host: 'gitea.example.com', id: 'https://gitea.example.com' },
  forgejo: { instance: 'https://codeberg.org', host: 'codeberg.org', id: 'https://codeberg.org' },
  gerrit: { instance: 'https://gerrit.example.com', host: 'gerrit.example.com', id: 'https://gerrit.example.com' },
} satisfies Record<Provider, { instance: string; host: string; id: string }>;

const loose = (type: string, text: string): [string, { base64: string }] => {
  const bytes = Buffer.from(`${type} ${Buffer.byteLength(text)}\0${text}`);
  const sha = createHash('sha1').update(bytes).digest('hex');
  return [sha, { base64: deflateSync(bytes).toString('base64') }];
};
const [tree, treeFile] = loose('tree', '');
export const commit = (message: string) => loose('commit', `tree ${tree}\nauthor Lab <lab@example.com> 1767225600 +0000\ncommitter Lab <lab@example.com> 1767225600 +0000\n\n${message}`);
const place = (sha: string) => `project/.git/objects/${sha.slice(0, 2)}/${sha.slice(2)}`;
export const [tip, tipFile] = commit('Subject\n\nChange-Id: I0123456789012345678901234567890123456789\n');

export const repository = (remotes: Record<string, string | [fetch: string, push: string]>, more = ''): NonNullable<Scene['files']> => ({
  'project/.git/HEAD': 'ref: refs/heads/feature\n',
  'project/.git/refs/heads/main': `${tip}\n`,
  'project/.git/refs/heads/feature': `${tip}\n`,
  [place(tree)]: treeFile,
  [place(tip)]: tipFile,
  'project/.git/config': `[core]\n\trepositoryformatversion = 0\n\tfilemode = true\n\tbare = false\n${Object.entries(remotes).map(([name, url]) => `[remote "${name}"]\n\turl = ${Array.isArray(url) ? `${url[0]}\n\tpushurl = ${url[1]}` : url}\n\tfetch = +refs/heads/*:refs/remotes/${name}/*\n`).join('')}${more}`,
});
export const url = (provider: Provider, project = 'acme/widget') => (provider === 'gerrit' ? `https://${home.gerrit.host}/a/${project}` : `https://${home[provider].host}/${project}.git`);

export type Account = { user: number; login: string; id: string; token: string; instance?: string; source?: 'oauth' | 'pat'; status?: 'valid' | 'invalid'; more?: Record<string, Json> };
export const account = (provider: Provider, n: number, more: Partial<Account> = {}): Account => ({
  user: 1000 + n, login: `worker${n}`, id: `occred:v1:${provider}:00000000-0000-4000-8000-${String(n).padStart(12, '0')}:r1`, token: `invented-${provider}-${n}`, ...more });
const credential = (provider: Provider, one: Account): Json => {
  const instance = one.instance ?? home[provider].instance;
  const base = { credentialId: one.id, revision: 1, providerUserId: `${instance}#${one.user}` };
  const end = { user: { id: one.user, login: one.login, name: `Worker ${one.user}` }, source: one.source ?? 'pat', scope: provider === 'github' ? 'repo' : '', status: one.status ?? 'valid' };
  const reason = one.status === 'invalid' ? { ...end, invalidReason: 'unauthorized' } : end;
  return provider === 'github' ? { ...base, accessToken: one.token, tokenType: 'bearer', createdAt: 1700000000000, ...reason, ...one.more } : { ...base, token: one.token, ...reason, ...one.more };
};
type Saved = { activeCredentialId: string | null; credentials: Json[]; cliDisabled: boolean; cliActive: boolean };
type Auth = { version: number; providers: Record<string, { instances: Record<string, Saved> }> };
export const signedIn = (accounts: [Provider, ...Account[]][], more: (state: Auth) => void = () => {}): NonNullable<Scene['files']> => {
  const state: Auth = { version: 5, providers: { gitlab: { instances: {} }, github: { instances: {} } } };
  const hub: Json[] = [];
  let active: Json = null;
  for (const [provider, ...list] of accounts) for (const one of list) {
    const at = one.instance ?? home[provider].instance;
    if (at === 'github.com') { hub.push(credential(provider, one)); if (one.status !== 'invalid') active ??= one.id; continue; }
    const section = state.providers[provider] ??= { instances: {} };
    const instance = section.instances[at] ??= { activeCredentialId: one.status === 'invalid' ? null : one.id, credentials: [], cliDisabled: false, cliActive: false };
    instance.credentials.push(credential(provider, one));
  }
  more(state);
  const files: NonNullable<Scene['files']> = { 'data/source-control-auth.json': state };
  if (hub.length > 0) files['data/github-auth.json'] = { version: 2, activeCredentialId: active, credentials: hub };
  return files;
};
export const clean: NonNullable<Scene['files']> = Object.fromEntries(['source-control-auth.json', 'source-control-bindings.json', 'source-control-mutations.json', 'source-control-instance-aliases.json', 'source-control-audit.json', 'git-identities.json', 'github-auth.json', 'pr-watch.json',
  'linear-auth.json', 'linear-mapping.json', 'linear-preferences.json', 'trackers.json'].map((name) => [`data/${name}`, null]));

type Word = string | number | boolean | null | undefined;
export type Values = Record<string, Word | Word[]>;
const text = (value: Word) => encodeURIComponent(String(value));
export const query = (values: Values) => Object.entries(values).filter(([, value]) => value !== undefined)
  .flatMap(([key, value]) => (Array.isArray(value) ? value : [value]).map((item) => `${key}=${/^\{\{\w+\}\}$/.test(String(item)) ? item : text(item)}`)).join('&');
export const context = <More extends Values = Record<never, never>>(provider: Provider, one: Account, more?: More) => ({
  directory: '/p/project', repositoryId: '{{repository}}', provider, instance: one.instance ?? home[provider].instance, accountId: one.id, bindingRevision: 0, primaryRemote: 'origin', ...more });
export const look: Step = { target: '/api/source-control/repository-context?directory=%2Fp%2Fproject', take: { repository: 'repositoryId', config: 'configRevision' } };
export const read = (provider: Provider, one: Account, path: string, more: Values = {}, step: Partial<Step> = {}): Step => {
  const { provider: _, ...rest } = context(provider, one, more);
  return { target: `/api/source-control/${provider}${path}?${query(rest)}`, ...step };
};
export const write = (provider: Provider, one: Account, path: string, key: string, target: Record<string, Json>, input: Record<string, Json>, more: Record<string, Json> = {}, step: Partial<Step> = {}): Step => ({
  method: 'POST', target: `/api/source-control/${provider}${path}`, body: { ...context(provider, one), idempotencyKey: key, target: { project: { owner: 'acme', name: 'widget' }, ...target }, ...input, ...more }, ...step });
export const scene = (name: string, steps: Step[], more: Omit<Partial<Scene>, 'name' | 'steps'> = {}): Scene => ({
  name, whole: true, world: {}, steps, ...more, files: { ...clean, ...more.files }, skip: `^repository-identities/|^guest-plugin-secret-bindings|^settings|^remote-clients|^opencode-trust|^projects/|^GET /api/session/ses_\\w+k\\d${more.skip ? `|${more.skip}` : ''}` });
export const ok = (json: Json, headers?: Record<string, string>): Answer => (headers ? { json, headers } : { json });
export type { Answer, Json, Scene, Step, World };
