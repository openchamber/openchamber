import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const home = await mkdtemp(join(tmpdir(), 'skill-routes-'));
const data = join(home, 'data');
Object.assign(process.env, { HOME: home, XDG_CONFIG_HOME: join(home, 'config'), OPENCHAMBER_DATA_DIR: data });
for (const name of ['OPENCODE_CONFIG', 'OPENCODE_CONFIG_DIR', 'OPENCODE_CONFIG_CONTENT', 'OPENCHAMBER_ENTERPRISE_MODE']) delete process.env[name];
const server = resolve(process.argv[2]);
const load = name => import(pathToFileURL(join(server, `lib/${name}.js`)));
const express = createRequire(resolve(process.argv[3], 'package.json'))('express');
const repo = join(home, 'repo');
await mkdir(join(repo, '.git'), { recursive: true });
await mkdir(data);
const skills = await load('opencode/skills');
const files = await load('opencode/skill-files');
const { SKILL_DIR, SKILL_SCOPE } = await load('opencode/config-files');
const { parseSkillRepoSource } = await load('skills-catalog/source');
const { registerSkillRoutes } = await load('opencode/skill-routes');
const clean = text => text.replaceAll(home, 'HOME').replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, 'UUID');
const logs = [];
const show = value => value instanceof Error ? `${value.name}: ${value.message}` : value;
for (const level of ['log', 'warn', 'error']) console[level] = (...args) => logs.push([level, ...args.map(show)]);

let upstream = 'ok';
const opencode = createServer((req, res) => {
  if (!req.url.startsWith('/api/skill') || upstream === 'fail') return res.writeHead(500, { 'content-type': 'application/json' }).end('{"error":"boom"}');
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ location: { directory: repo }, data: [
    { id: 'report', name: 'Report', path: 'skill://report/SKILL.md', description: 'Built in', content: '# Report\n\nBody' },
    { id: 'found', name: 'found', path: join(repo, '.agents/skills/found/SKILL.md'), description: 'From OpenCode' },
  ] }));
}).listen(0, '127.0.0.1');
await once(opencode, 'listening');
const calls = [];
const profiles = {
  none: undefined, system: { id: 'system' }, open: { transport: 'anonymous' }, ssh: { transport: 'ssh', sshCredentialId: 'key-one' },
  badssh: { transport: 'ssh', sshCredentialId: 4 }, odd: { transport: 'other' }, broken: { transport: 'account', account: { provider: 'github' } },
  ...Object.fromEntries(['good', 'missing', 'expired', 'zero', 'other', 'refused', 'throws'].map(accountId =>
    [accountId, { transport: 'account', account: { provider: 'github', instance: 'github.com', accountId } }])),
};
let scan = async () => ({ ok: true, items: [] });
let install = scan;
let readSettings = async () => ({ skillCatalogs: [{ id: 'mine', label: 'Mine', source: 'git@git.example.com:me/skills.git', subpath: 'pack', gitIdentityId: 'ssh' }] });
const dependencies = {
  resolveProjectDirectory: async () => { if (fallback instanceof Error) throw fallback; return { directory: fallback, error: null }; },
  resolveOptionalProjectDirectory: async req => req.query.bad ? { directory: null, error: 'Directory is outside the project' }
    : { directory: req.query.directory === 'repo' ? repo : null, error: null },
  readSettingsFromDisk: () => readSettings(),
  sanitizeSkillCatalogs: value => value,
  isUnsafeSkillRelativePath: value => !value || value.startsWith('/') || value.split(/[\\/]/).includes('..'),
  buildOpenCodeUrl: path => `http://127.0.0.1:${opencode.address().port}${path}`,
  getOpenCodeAuthHeaders: () => ({ Authorization: 'Bearer local' }),
  getOpenCodePort: () => upstream === 'off' ? 0 : opencode.address().port,
  getManagedOpenCodeProcessEnv: () => ({ OPENCODE_DISABLE_CLAUDE_CODE_SKILLS: '1' }),
  ...skills, ...files, SKILL_SCOPE, SKILL_DIR,
  getCuratedSkillsSources: () => [
    { id: 'acme', label: 'Acme', description: 'Curated', source: 'acme/skills', defaultSubpath: 'skills', excludedSkills: ['docx'] },
    { id: 'plain', label: 'Plain', source: 'plain/skills' }, { id: 'broken', label: 'Broken', source: 'not a source' },
  ],
  getCacheKey: input => { calls.push(['cache', input]); return JSON.stringify(input); },
  scanWithCache: (key, read, options) => { calls.push(['scanWithCache', key, options]); return read(); },
  parseSkillRepoSource,
  scanSkillsRepository: input => { calls.push(['scan', { ...input, credentialResolver: input.credentialResolver === resolver }]); return scan(input); },
  installSkillsFromRepository: input => {
    calls.push(['install', { ...input, credentialResolver: input.credentialResolver === resolver, recordInstall: input.recordInstall instanceof Function }]);
    return install(input);
  },
  fetchGitHubRepoMetas: async repos => { calls.push(['metas', repos]); return { 'acme/skills': { stars: 5, repoUpdatedAt: '2026-01-02' }, 'plain/skills': { stars: '7' } }; },
  getProfiles: () => [{ id: 'work', name: 'Work', userName: 'W', userEmail: 'w@example.com', account: { accountId: 'secret' } }],
  getProfile: id => profiles[id],
  createHttpsCredentialReference: input => { calls.push(['reference', input]); if (input.credentialId === 'throws') throw new Error('locked'); return `ref-${input.credentialId}`; },
  resolveSourceControlAccount: async ({ accountId }) => {
    if (accountId === 'missing') return null;
    if (accountId === 'refused') throw new Error('store is locked');
    return { credentialId: accountId === 'other' ? 'x' : accountId, status: accountId === 'expired' ? 'expired' : 'valid', credentialRevision: accountId === 'zero' ? 0 : 3, providerUserId: 'u1' };
  },
  credentialResolver: {},
};
const resolver = dependencies.credentialResolver;
let fallback = null;
const app = express();
app.use(express.json());
registerSkillRoutes(app, dependencies);
const listener = app.listen(0, '127.0.0.1');
await once(listener, 'listening');
const transcript = [];
async function call(method, path, body, status) {
  const response = await fetch(`http://127.0.0.1:${listener.address().port}/api/config/${path}`, {
    method, headers: body === undefined ? {} : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = clean(await response.text());
  const headers = Object.fromEntries(['content-type', 'cache-control', 'x-powered-by'].map(name => [name, response.headers.get(name)]));
  transcript.push([method, path, body, response.status, headers, response.status === 500 && text.startsWith('<') ? 'HTML' : text]);
  if (status) assert.equal(response.status, status, `${method} ${path}: ${text}`);
  return text;
}
async function tree(root) {
  const rows = [];
  for (const entry of (await readdir(root, { recursive: true, withFileTypes: true })).sort((a, b) => join(a.parentPath, a.name).localeCompare(join(b.parentPath, b.name)))) {
    const path = join(entry.parentPath, entry.name);
    rows.push([clean(path), entry.isFile() ? clean(await readFile(path, 'utf8')) : entry.isSymbolicLink() ? 'link' : 'dir']);
  }
  return rows;
}
const snapshot = async label => transcript.push([label, await tree(home)]);
const put = async (path, text) => { await mkdir(dirname(path), { recursive: true }); await writeFile(path, text); };
const body = (name, text = 'Body') => `---\nname: ${name}\ndescription: ${name} skill\n---\n${text}\n`;
try {
  const at = 'directory=repo';
  await put(join(repo, '.agents/skills/found/SKILL.md'), body('found'));
  await put(join(repo, '.agents/skills/found/references/guide.md'), '# Guide');
  await put(join(repo, '.claude/skills/twin/SKILL.md'), body('twin', 'Claude'));
  await put(join(repo, '.opencode/skills/twin/SKILL.md'), body('twin', 'Project'));
  await put(join(home, 'outside.md'), 'private');

  for (const query of [at, '', 'machineOnly=1', 'bad=1', `${at}&machineOnly=1`]) await call('GET', `skills?${query}`);
  fallback = repo;
  await call('GET', 'skills', undefined, 200);
  await call('GET', 'skills?machineOnly=1', undefined, 200);
  fallback = new Error('no project');
  await call('GET', 'skills', undefined, 200);
  fallback = null;
  upstream = 'fail';
  await call('GET', `skills?${at}`, undefined, 200);
  upstream = 'off';
  await call('GET', `skills?${at}`, undefined, 200);
  upstream = 'ok';

  for (const name of ['found', 'twin', 'Report', 'nobody', '..%2F..%2Foutside', '%zz']) await call('GET', `skills/${name}?${at}`);
  await call('GET', 'skills/found?bad=1', undefined, 400);

  const file = (name, path, query = at) => `skills/${name}/files/${path}?${query}`;
  const guide = encodeURIComponent('references/guide.md');
  await call('GET', file('found', guide), undefined, 200);
  await call('GET', file('found', 'references/guide.md'));
  await call('GET', file('found', 'none.md'), undefined, 404);
  await call('GET', file('nobody', guide), undefined, 404);
  await call('GET', file('found', guide, 'bad=1'), undefined, 400);
  for (const path of ['..%2F..%2F..%2F..%2Foutside.md', '%2Fetc%2Fpasswd', '%252e%252e%252foutside.md', '%25zz']) {
    for (const method of ['GET', 'PUT', 'DELETE']) await call(method, file('found', path), method === 'PUT' ? { content: 'changed' } : undefined);
  }
  assert.equal(await readFile(join(home, 'outside.md'), 'utf8'), 'private');
  await symlink(join(home, 'outside.md'), join(repo, '.agents/skills/found/link.md'));
  await symlink(home, join(repo, '.agents/skills/found/up'));
  for (const path of ['link.md', 'up%2Foutside.md']) {
    for (const method of ['GET', 'PUT', 'DELETE']) await call(method, file('found', path), method === 'PUT' ? { content: 'changed' } : undefined);
  }
  await call('PUT', file('found', 'scripts%2Frun.sh'), { content: 'echo 1' }, 200);
  await call('PUT', file('found', 'empty.md'), {}, 200);
  await call('PUT', file('found', 'none.md'), undefined, 500);
  await call('PUT', file('nobody', 'a.md'), { content: 'x' }, 404);
  await call('DELETE', file('found', 'scripts%2Frun.sh'), undefined, 200);
  await call('DELETE', file('found', 'scripts%2Frun.sh'));
  await writeFile(join(repo, '.agents/skills/found/locked.md'), 'locked');
  await chmod(join(repo, '.agents/skills/found/locked.md'), 0);
  if (process.getuid() !== 0) for (const method of ['GET', 'PUT']) await call(method, file('found', 'locked.md'), method === 'PUT' ? { content: 'x' } : undefined, 403);
  await chmod(join(repo, '.agents/skills/found/locked.md'), 0o600);
  await snapshot('files');

  const make = { description: 'New skill', instructions: 'Do it.' };
  await call('POST', `skills/fresh?${at}`, { ...make, scope: 'project', source: 'agents' }, 200);
  await call('POST', `skills/fresh?${at}`, { ...make, scope: 'project', source: 'agents' });
  await call('POST', 'skills/global', { ...make, scope: 'user' }, 200);
  await call('POST', 'skills/lost', { ...make, scope: 'project' }, 400);
  await call('POST', `skills/nobody?${at}`, undefined, 500);
  await call('POST', `skills/${encodeURIComponent('../escape')}?${at}`, { ...make, scope: 'project' }, 500);
  await call('POST', `skills/Bad%20Name?${at}`, { ...make, scope: 'project' }, 500);
  await call('POST', `skills/plain?${at}`, { scope: 'project' });
  await call('POST', 'skills/fresh?bad=1', make, 400);
  await call('PATCH', `skills/fresh?${at}`, { description: 'Changed', instructions: 'Again.' }, 200);
  await call('PATCH', `skills/twin?${at}`, { description: 'Aimed', targetPath: join(repo, '.claude/skills/twin/SKILL.md') });
  await call('PATCH', `skills/twin?${at}`, { description: 'Aimed', targetPath: join(home, 'outside.md') });
  await call('PATCH', `skills/fresh?${at}`, undefined);
  await call('PATCH', `skills/nobody?${at}`, { description: 'x' }, 500);
  await call('PATCH', `skills/fresh?${at}`, { renameTo: ' renamed ' }, 200);
  await call('PATCH', `skills/renamed?${at}`, { renameTo: '../escape' }, 500);
  await call('PATCH', `skills/renamed?${at}`, { renameTo: 'found' });
  await call('PATCH', 'skills/renamed?bad=1', {}, 400);
  await snapshot('edits');

  const turn = 'skill-switch';
  await call('PUT', `${turn}?${at}`, { id: 'found', enabled: false, scope: 'project' }, 200);
  await call('PUT', `${turn}?${at}`, { id: 'found', enabled: false, scope: 'project' }, 200);
  await call('PUT', turn, { id: 'global', enabled: false, scope: 'user' }, 200);
  await snapshot('switched');
  await call('PUT', `${turn}?${at}`, { id: 'found', enabled: true, scope: 'project' }, 200);
  for (const input of [undefined, {}, { id: 'found', enabled: 'no', scope: 'user' }]) await call('PUT', turn, input, 400);
  await call('PUT', turn, { id: 'found', enabled: true, scope: 'project' }, 400);
  await call('PUT', `${turn}?bad=1`, { id: 'found', enabled: true, scope: 'user' }, 400);

  const item = (skillName, more) => ({ repoSource: 'acme/skills', skillName, skillDir: `skills/${skillName}`, installable: true, ...more });
  await writeFile(join(data, 'skills-installed-sources.json'), JSON.stringify({ version: 1, entries: [
    { skillName: 'found', skillDir: 'skills/found', sourceId: 'acme', scope: 'project', source: 'agents', directory: repo, sourceRef: 'acme/skills' },
  ] }));
  await call('GET', 'skills/catalog', undefined, 200);
  await call('GET', 'skills/catalog?bad=1', undefined, 400);
  await call('GET', 'skills/catalog/identities', undefined, 200);
  const catalog = (id, more = '') => `skills/catalog/source?${at}${id === null ? '' : `&sourceId=${id}`}${more}`;
  scan = async () => ({ ok: true, items: [item('docx'), item('found'), item('twin'), item('none'), { skillDir: 'x' }, item(7), item('')] });
  for (const id of ['acme', 'plain', 'mine', 'broken', 'unknown', '', null]) await call('GET', catalog(id));
  await call('GET', catalog('acme', '&refresh=TRUE'), undefined, 200);
  await call('GET', 'skills/catalog/source?bad=1', undefined, 400);
  for (const answer of [null, 'text', { ok: false }, { ok: false, error: { kind: 'authRequired', message: 'Sign in', sshOnly: true } },
    { ok: false, error: { kind: 'networkError', message: 'offline' } }, { ok: true }, { ok: true, items: 'text' }, { ok: true, items: [null] }]) {
    scan = async () => answer;
    await call('GET', catalog('acme'));
  }
  for (const error of [new Error('scan failed'), new Error(''), null, 'text']) {
    scan = async () => { throw error; };
    await call('GET', catalog('acme'), undefined, 500);
    await call('POST', 'skills/scan', { source: 'acme/skills' }, 500);
  }
  readSettings = async () => { throw new Error('settings are unreadable'); };
  await call('GET', 'skills/catalog', undefined, 500);
  await call('GET', catalog('acme'), undefined, 500);
  readSettings = async () => ({});

  scan = async () => ({ ok: true, items: [item('one')] });
  await call('POST', 'skills/scan', undefined, 200);
  await call('POST', 'skills/scan', { source: 7, subpath: 'a' }, 200);
  for (const id of ['global', ...Object.keys(profiles)]) await call('POST', 'skills/scan', { source: 'acme/skills', gitIdentityId: id });
  await call('POST', 'skills/scan', { source: 'not a source', gitIdentityId: 'good' }, 200);
  for (const kind of ['authRequired', 'conflicts', 'invalidSource']) {
    scan = async () => ({ ok: false, error: { kind, message: kind } });
    install = scan;
    await call('POST', 'skills/scan', { source: 'acme/skills' });
    await call('POST', 'skills/install', { source: 'acme/skills', scope: 'user' });
  }
  const wanted = { source: 'acme/skills', scope: 'user', selections: [{ skillDir: 'skills/one' }, null, 'text'], conflictPolicy: 'prompt' };
  install = async ({ recordInstall }) => {
    const entry = { skillName: 'one', skillDir: 'skills/one', scope: 'user', source: 'opencode', commit: 'a'.repeat(40) };
    recordInstall(entry);
    return { ok: true, installed: [entry] };
  };
  await call('POST', 'skills/install', { ...wanted, sourceId: ' acme ', conflictDecisions: { one: 'skip' } }, 200);
  await call('POST', `skills/install?${at}`, { ...wanted, scope: 'project', selections: 'all', conflictDecisions: null }, 200);
  await call('POST', 'skills/install', { ...wanted, scope: 'project' }, 400);
  await call('POST', 'skills/install?bad=1', { ...wanted, scope: 'project' }, 400);
  await call('POST', 'skills/install', { ...wanted, gitIdentityId: 'missing' }, 401);
  await snapshot('installed');
  install = async () => ({ ok: true, skipped: [{ skillName: 'one', reason: 'exists' }] });
  await call('POST', 'skills/install', undefined, 200);
  install = async () => { throw new Error('clone failed'); };
  await call('POST', 'skills/install', wanted, 500);

  for (const query of ['scope=user', 'source=agents', 'scope=project&source=elsewhere', 'installationId=', 'scope=project&source=agents&installationId=',
    'scope=project&source=opencode&installationId=stale', 'bad=1']) await call('DELETE', `skills/found?${at}&${query}`);
  for (const name of ['..%2Frepo', '%2e%2e', 'a%5Cb', 'a%3Ab', 'nobody']) await call('DELETE', `skills/${name}?${at}`);
  await call('DELETE', `skills/twin?${at}&scope=project&source=claude`, undefined, 200);
  await snapshot('one copy deleted');
  await call('DELETE', `skills/found?${at}&scope=project&source=agents`, undefined, 200);
  await call('DELETE', `skills/twin?${at}`, undefined, 200);
  await call('DELETE', `skills/twin?${at}`, undefined, 500);
  await snapshot('deleted');
  process.stdout.write(`${[...transcript, ['calls', calls], ['logs', logs]].map(row => clean(JSON.stringify(row))).join('\n')}\n`);
} finally {
  for (const open of [listener, opencode]) { open.closeAllConnections(); open.close(); }
  await rm(home, { recursive: true, force: true });
}
