// What a server does with what the one before it left: a pull request a chat waits on, and accounts of Git hosts
// that have no Git profile yet. Start the stand with --managed --seed=scenes/scm-start.ts.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { account, repository, scene, signedIn, url, type Json, type Scene, type Step } from '../scm/build.ts';
import { granted, installed } from '../scm/guest.ts';
import { host as forge } from './scm-ext-hosts.ts';
import { graphql, head, summary, world } from './scm-github.ts';

const one = account('github', 9801), ext = forge();
const now = Date.now(), id = 'ses_started1', gone = 'ses_started2', number = 9801, address = `https://github.com/acme/widget/pull/${number}`;
const item = { kind: 'pull', provider: 'github', instance: 'github.com', owner: 'acme', repo: 'widget', number };
const last = { state: 'open', headSha: head, checks: 'success', merge: 'clean', activity: 3, title: 'Change 3' };
const wait = (sessionID: string, more: Record<string, Json> = {}): Json => ({ sessionID, directory: '/p/project', url: address, item, startedAt: now - 90_000, baselineAt: now - 90_000, last, queueRemoval: { cursor: null }, wake: null, ...more });
export const seed = (dir: string) => {
  const saved = signedIn([['github', one], ['gitlab', account('gitlab', 9802)]], (state) => {
    (state.providers as Record<string, Json>)['ext-acmegit'] = { instances: { 'https://forge.example.com': { activeCredentialId: 'occred:v1:ext-acmegit:00000000-0000-4000-8000-000000000007:r1', cliDisabled: false, cliActive: false, credentials: ['worker', 'nobody'].map((login, i) => ({
      credentialId: `occred:v1:ext-acmegit:00000000-0000-4000-8000-00000000000${7 + i}:r1`, revision: 1, providerUserId: `https://forge.example.com#${7 + i}`, token: 'invented-ext', source: 'pat', scope: '', status: 'valid', user: { id: 7 + i, login, name: i === 0 ? 'The worker' : '', ...(i === 0 ? { email: 'worker@example.com' } : {}) } })) } } };
  });
  const files = { ...repository({ origin: url('github') }), ...installed(ext), ...saved,
    'data/pr-watch.json': { version: 1, revision: now - 90_000, watches: [wait(id), wait(gone, { item: { ...item, kind: 'issue' } }), { sessionID: 'x' }] } };
  for (const [name, value] of Object.entries(files)) {
    if (value === null) continue;
    const file = path.join(dir, name), bytes = typeof value === 'object' && 'base64' in (value as object);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, bytes ? Buffer.from((value as { base64: string }).base64, 'base64') : typeof value === 'string' ? value : JSON.stringify(value), { mode: name.startsWith('data/') ? 0o600 : 0o644 });
  }
};
const said = (more: Record<string, Json>) => { const a0 = { pullRequest: { ...summary, number, url: address, ...more }, queueRemoval: { timelineItems: { nodes: [] } } }; return graphql({ 'a0:': { data: { a0 } }, 'a0 ': { data: { a0 } } }); };
const row = { data: { id, title: 'Tidy the shed', agent: 'build', model: { id: 'm', providerID: 'p' }, location: { directory: '/p/project' }, time: { created: 1, updated: 2, idle: 3 }, cost: 0, tokens: {} } };
const core: NonNullable<Scene['core']> = { [`GET /api/session/${id}`]: { json: row }, [`GET /api/session/${id}/message`]: { json: { data: [], cursor: {} } }, 'GET /api/session/active': { json: { data: {} } }, [`POST /api/session/${id}/prompt`]: { json: { data: {} } }, 'GET /api/experimental/job': { json: { data: [] } } };
const list: Step = { target: '/api/pr-watch' };
// The order matters: each follows from what the one before it left.
export default [
  scene('start: profiles for accounts that had none', [{ ...granted(ext), settle: 1500 }, { target: '/api/source-control/providers' }, { target: '/api/git/identities' }, { target: '/api/git/identities' }], { world, files: {}, skip: 'pr-watch|tracked-items', hush: 'PrSummary' }),
  { ...scene('start: a saved watch goes on', [list, { ...list, settle: 36_000 }, list], { world: { ...world, ...said({ state: 'MERGED' }) }, mine: id, skip: 'tracked-items|lock\\.guard|^GET /api/session/', files: {} }), core },
].map((item) => ({ ...item, files: {} })) as Scene[];
