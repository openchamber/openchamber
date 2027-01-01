// What all five services share: the lists, the accounts, the binding of a repository and the doors.
import { account, clean, context, home, look, ok, providers, query, read, repository, scene, signedIn, url, write, type Json, type Provider, type Scene, type Step, type World } from '../scm/build.ts';

const out: Scene[] = [];
const base = '/api/source-control';
const on = (provider: Provider, instance = home[provider].instance) => `instance=${encodeURIComponent(instance)}`;
let n = 0;
const next = () => (n += 1);

// Who the service says the token belongs to.
const person = (provider: Provider, id: number, login: string, more: Record<string, Json> = {}): Json => ({
  github: { id, login, name: 'Worker', email: 'worker@example.com', avatar_url: 'https://example.com/a.png', ...more },
  gitlab: { id, username: login, name: 'Worker', email: 'worker@example.com', avatar_url: 'https://example.com/a.png', ...more },
  gitea: { id, login, full_name: 'Worker', email: 'worker@example.com', avatar_url: 'https://example.com/a.png', ...more },
  forgejo: { id, login, full_name: 'Worker', email: 'worker@example.com', avatar_url: 'https://example.com/a.png', ...more },
  gerrit: { _account_id: id, username: login, name: 'Worker', email: 'worker@example.com', avatars: [{ url: 'https://example.com/a.png', height: 32 }], ...more },
} as Record<Provider, Json>)[provider];
const userAt: Record<Provider, string> = { github: 'GET https://api.github.com/user', gitlab: 'GET https://gitlab.com/api/v4/user', gitea: 'GET https://gitea.example.com/api/v1/user', forgejo: 'GET https://codeberg.org/api/v1/user', gerrit: 'GET https://gerrit.example.com/a/accounts/self' };
const versionAt: Record<Provider, World> = {
  github: {},
  gitlab: { 'GET https://gitlab.com/api/v4/version': ok({ version: '17.5.0' }), 'POST https://gitlab.com/oauth/authorize_device': ok({ device_code: 'x', user_code: 'A-B', verification_uri: 'https://gitlab.com/oauth/device', expires_in: 300, interval: 5 }) },
  gitea: { 'GET https://gitea.example.com/api/v1/version': ok({ version: '1.22.3' }) },
  forgejo: { 'GET https://codeberg.org/api/v1/version': ok({ version: '9.0.0+gitea-1.22.0' }) },
  gerrit: { 'GET https://gerrit.example.com/config/server/version': { text: ')]}\'\n"3.10.1"', headers: { 'content-type': 'application/json' } } },
};
const good = (provider: Provider, id = 77, login = 'worker'): World => ({ ...versionAt[provider], [userAt[provider]]: ok(person(provider, id, login), provider === 'github' ? { 'x-oauth-scopes': 'repo, read:org' } : undefined) });

const lists: Step[] = [{ target: `${base}/providers` }, { target: `${base}/instances` }];
out.push(scene('lists of an empty profile', lists));
out.push(scene('a service nobody knows', ['nobody', 'ext-none', 'GITHUB', 'constructor', 'github/nothing', ''].flatMap((id) => [{ target: `${base}/${id}` }, { target: `${base}/${id}/auth/status` }, { method: 'POST', target: `${base}/${id}/auth/token`, body: {} }])));
for (const auth of ['none', 'device', 'hub'] as const) out.push(scene(`who may ask: ${auth}`, [look, ...[...lists, { target: `${base}/binding?directory=%2Fp%2Fproject` }, { method: 'POST', target: `${base}/binding/provider`, body: {} }, { method: 'POST', target: `${base}/instances/aliases`, body: {} },
  ...providers.flatMap((provider) => [{ target: `${base}/${provider}/auth/accounts?${on(provider)}` }, { target: `${base}/${provider}/pulls/list?${on(provider)}` }, { method: 'POST', target: `${base}/${provider}/pr/create`, body: {} }, { method: 'POST', target: `${base}/${provider}/auth/token?${on(provider)}`, body: {} }]),
  { target: '/api/github/auth/accounts' }, { target: '/api/linear/auth/status' }, { target: '/api/tracker/providers' }, { target: '/api/pr-watch' }].map((step) => ({ ...step, auth }))], { files: repository({ origin: url('github') }) }));

for (const provider of providers) {
  const at = `${base}/${provider}`;
  const here = on(provider);
  const one = account(provider, next()), two = account(provider, next()), gone = account(provider, next(), { status: 'invalid' });
  const other = account(provider, next(), { instance: provider === 'github' ? 'ghe.example.com' : `https://${provider}.other.example` });
  const files = signedIn([[provider, one, two, gone, other]]);
  const states = [{ target: `${at}/auth/status?${here}` }, { target: `${at}/auth/accounts?${here}` }, { target: `${at}/capabilities?${here}` }, { target: `${base}/instances` }];
  out.push(scene(`${provider}: nobody signed in`, [...states, { target: `${at}/me?${here}` }, { target: `${at}/auth/status` }, { target: `${at}/auth/accounts` }, { target: `${at}/capabilities` }, { target: `${at}/capabilities?${here}&noDeviceGrant=1` }], { world: good(provider) }));
  out.push(scene(`${provider}: two accounts and one refused`, [...states, { method: 'POST', target: `${at}/auth/activate?${here}`, body: { accountId: two.id } }, ...states, { method: 'POST', target: `${at}/auth/activate?${here}`, body: { accountId: gone.id } }, { method: 'POST', target: `${at}/auth/activate?${here}`, body: { accountId: 'nobody' } }, { method: 'POST', target: `${at}/auth/activate?${here}`, body: {} },
    { method: 'DELETE', target: `${at}/auth?${here}&accountId=${encodeURIComponent(two.id)}` }, ...states, { method: 'DELETE', target: `${at}/auth?${here}&accountId=nobody` }, { method: 'DELETE', target: `${at}/auth?${here}` }, { method: 'DELETE', target: `${at}/auth?${here}`, body: { accountId: ` ${one.id}` } }, { method: 'DELETE', target: `${at}/auth?${here}`, body: { accountId: one.id } }, { target: `${at}/auth/status?${here}` }], { files, world: good(provider, 1002, 'worker') }));
  for (const [name, answer] of Object.entries({ '401': { status: 401, json: { message: 'Bad credentials' } }, '403': { status: 403, json: { message: 'Forbidden' } }, '404': { status: 404, json: { message: 'Not Found' } }, '500': { status: 500, text: 'oops' }, 'no JSON': { text: '<html>' }, 'an odd answer': { json: { id: 'x' } } } as Record<string, World[string]>)) {
    const world = { ...good(provider), [userAt[provider]]: answer };
    out.push(scene(`${provider}: the account is asked, ${name}`, [{ target: `${at}/auth/status?${here}` }, { target: `${at}/auth/accounts?${here}` }, { target: `${at}/capabilities?${here}` }, { method: 'POST', target: `${at}/auth/token?${here}`, body: { token: 'invented-new', username: 'worker' } }], { files, world }));
  }
  const token = (body: Json): Step => ({ method: 'POST', target: `${at}/auth/token?${here}`, body, take: { added: 'x' } });
  out.push(scene(`${provider}: a token is added`, [token({ token: 'invented-new', username: 'worker' }), ...states, token({ token: 'invented-newer', username: 'worker' }), ...states, token({}), token({ token: '  ' }), token({ token: 7 }), token({ token: 'x' }), token({ token: 'x', username: 'a:b' }), token([]), token(null), { method: 'POST', target: `${at}/auth/token?${here}`, raw: '{', headers: { 'content-type': 'application/json' } }, { method: 'POST', target: `${at}/auth/token?${here}` }, { method: 'POST', target: `${at}/auth/token`, body: { token: 'x', username: 'worker' } }], { world: good(provider) }));
  for (const sshUrl of ['ssh://git@ssh.example.com:2222', 'git@ssh.example.com', 'ssh.example.com:22', '', '   ', null, 7, 'https://x.example', 'ssh://a/b', '[::1]:2200'] as Json[]) out.push(scene(`${provider}: SSH address ${JSON.stringify(sshUrl)}`, [{ method: 'POST', target: `${at}/auth/ssh-url?${here}`, body: { sshUrl } }, { target: `${base}/instances` }], { files }));
  out.push(scene(`${provider}: a CLI`, [true, false].flatMap((disabled) => [{ method: 'POST', target: `${at}/auth/cli?${here}`, body: { disabled } }, { target: `${at}/auth/status?${here}` }, { target: `${at}/auth/accounts?${here}` }]), { files, world: good(provider) }));
  out.push(scene(`${provider}: device sign-in`, [{ method: 'POST', target: `${at}/auth/start?${here}`, body: {}, take: { flow: 'flowId' } }, ...['{{flow}}', '', 'nothing', '{{flow}}'].map((flowId) => ({ method: 'POST', target: `${at}/auth/complete?${here}`, body: { flowId } }))], {
    world: { ...good(provider), 'POST https://github.com/login/device/code': ok({ device_code: 'dev1', user_code: 'AB-12', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 }), 'POST https://github.com/login/oauth/access_token': [ok({ error: 'authorization_pending' }), ok({ access_token: 'invented-device', scope: 'repo', token_type: 'bearer' })],
      'POST https://gitlab.com/oauth/token': [{ status: 400, json: { error: 'authorization_pending' } }, ok({ access_token: 'invented-device', refresh_token: 'invented-refresh', expires_in: 7200, scope: 'api' })] } }));
  // Addresses of an own server.
  for (const instance of ['', 'x y', 'http://plain.example', 'http://127.0.0.1:9', 'http://192.168.1.9', 'https://UPPER.example/', 'https://a.example/path', 'https://u:p@a.example', 'ghe.example.com', 'ftp://a.example'])
    out.push(scene(`${provider}: address ${JSON.stringify(instance)}`, [{ target: `${at}/auth/status?${on(provider, instance)}` }, { target: `${at}/auth/accounts?${on(provider, instance)}` }, { target: `${at}/capabilities?${on(provider, instance)}` }, { method: 'POST', target: `${at}/auth/token?${on(provider, instance)}`, body: { token: 'x', username: 'worker' } }], { files, world: { 'GET https://upper.example/*': { status: 404 } } }));
  const alias = (body: Json): Step => ({ method: 'POST', target: `${base}/instances/aliases`, body });
  const mine = other.instance ?? '';
  out.push(scene(`${provider}: other names of a server`, [alias({ provider, instance: mine, aliases: ['https://alias.example'] }), { target: `${base}/instances` }, alias({ provider, instance: mine, aliases: ['a.example', 'a.example', 'B.example'] }), alias({ provider, instance: mine, aliases: ['x y'] }), alias({ provider, instance: mine, aliases: 'x' }), alias({ provider, instance: mine, aliases: Array(9).fill('x.example') }),
    alias({ provider, instance: mine, aliases: [home[provider].host] }), alias({ provider, instance: home[provider].instance, aliases: ['z.example'] }), alias({ provider, instance: 'https://unknown.example', aliases: [] }), alias({ provider: 'nobody' }), alias([]), alias({ provider, instance: '' }), alias({ provider, instance: mine, aliases: [] }), { target: `${base}/instances` }], { files }));

  // The binding of a repository.
  const repo = repository({ origin: url(provider), fork: url(provider, 'worker/widget'), local: '/somewhere/else' });
  const all = { ...files, ...repo };
  const binding: Step = { target: `${base}/binding?directory=%2Fp%2Fproject`, take: { repository: 'repository.repositoryId', config: 'repository.configRevision' } };
  const bind = (body: Record<string, Json>): Step => ({ method: 'POST', target: `${base}/binding/provider`, body: { directory: '/p/project', expectedRepositoryId: '{{repository}}', ...body } });
  const mineAt = (more: Record<string, Json> = {}) => ({ provider, instance: home[provider].instance, accountId: one.id, primaryRemote: 'origin', ...more });
  out.push(scene(`${provider}: bound, changed, removed`, [look, binding, bind({ expectedRevision: 0, operation: 'add', provider: mineAt() }), binding, bind({ expectedRevision: 0, operation: 'add', provider: mineAt() }), bind({ expectedRevision: 1, operation: 'add', provider: mineAt() }), bind({ expectedRevision: 1, operation: 'add', provider: mineAt({ primaryRemote: 'fork' }) }),
    bind({ expectedRevision: 2, operation: 'replace', target: mineAt(), provider: mineAt({ accountId: two.id }) }), bind({ expectedRevision: 3, operation: 'replace', target: mineAt(), provider: mineAt() }), bind({ expectedRevision: 3, operation: 'remove', target: mineAt({ accountId: two.id }) }), binding,
    bind({ expectedRevision: 4, operation: 'add', provider: mineAt({ primaryRemote: 'nothing' }) }), bind({ expectedRevision: 4, operation: 'add', provider: mineAt({ instance: 'https://else.example' }) }), bind({ expectedRevision: 4, operation: 'add', provider: mineAt({ repository: { owner: 'x', name: 'y' } }) }), bind({ expectedRevision: 4, operation: 'add' }), bind({ operation: 'add' }), bind({ operation: 'else' }),
    { method: 'POST', target: `${base}/binding/provider`, body: [] }, { method: 'POST', target: `${base}/binding/reset`, body: { directory: '/p/project', expectedRepositoryId: '{{repository}}', expectedRevision: 4, expectedConfigRevision: '{{config}}', confirmed: true } }, binding], { files: all }));
  out.push(scene(`${provider}: an account leaves a bound repository`, [binding, bind({ expectedRevision: 0, operation: 'add', provider: mineAt() }), { method: 'DELETE', target: `${at}/auth?${here}&accountId=${encodeURIComponent(one.id)}` }, binding, token({ token: 'invented-back', username: 'worker' }), binding], { files: all, world: good(provider, one.user, one.login) }));
  const fetchPrint = { take: { fetch: '=repository.remotes.1.fetch.fingerprint', push: '=repository.remotes.1.push.fingerprint' } };
  const transport = (path: string, body: Record<string, Json>): Step => ({ method: 'POST', target: `${base}/binding/transport${path}`, body: { directory: '/p/project', expectedRepositoryId: '{{repository}}', expectedConfigRevision: '{{config}}', expectedFetchFingerprint: '{{fetch}}', expectedPushFingerprint: '{{push}}', remote: 'origin', ...body } });
  out.push(scene(`${provider}: how Git signs in`, [binding, { ...binding, ...fetchPrint }, transport('', { expectedRevision: 0, transport: 'https', credentialAccount: { provider, instance: home[provider].instance, accountId: one.id } }), binding, transport('', { expectedRevision: 1, transport: 'system' }), transport('', { expectedRevision: 1, transport: 'system', unverifiedConfirmed: true }), binding, transport('', { expectedRevision: 2, transport: 'anonymous' }), transport('', { expectedRevision: 3, transport: 'ssh', sshCredentialId: 'x' }), transport('', { expectedRevision: 3, transport: 'https', credentialAccount: { provider, instance: home[provider].instance, accountId: 'nobody' } }),
    transport('', { expectedRevision: 3, transport: 'https', credentialAccount: { provider, instance: 'https://else.example', accountId: one.id } }), transport('/remove', { expectedRevision: 3 }), transport('/remove', { expectedRevision: 4 }), transport('/remove', {}), binding], { files: all, look: ['project/.git/config'] }));

  // The context every read and write names.
  const list = (more: Record<string, unknown>, step: Partial<Step> = {}) => read(provider, one, '/pulls/list', more, step);
  const say = (body: Json): Step => ({ method: 'POST', target: `${at}/pr/comment`, body });
  const full = context(provider, one) as unknown as Record<string, Json>;
  out.push(scene(`${provider}: a wrong context`, [look, ...Object.keys(full).filter((key) => key !== 'provider').flatMap((key) => [list({ [key]: undefined }), list({ [key]: 'wrong' }), list({ [key]: '' })]), list({ linked: '1' }), list({ linked: '1', primaryRemote: undefined }), list({ primaryRemote: 'fork' }), list({ primaryRemote: 'local' }), list({ accountId: two.id }), list({ accountId: gone.id }), list({ bindingRevision: 7 }),
    ...Object.keys(full).map((key) => say({ ...full, [key]: 'wrong' })), ...Object.keys(full).map((key) => say({ ...full, [key]: null })), say(full), say({ ...full, idempotencyKey: 'k' }), say({ ...full, idempotencyKey: 'k', target: {} }), say({ ...full, idempotencyKey: 'k', target: { project: { owner: 'acme', name: 'widget' }, number: 0 } }), say({ ...full, idempotencyKey: 'k', target: { project: { owner: 'acme', name: 'widget' }, number: 1 } }), say([]), say(null)], { files: all }));
  out.push(scene(`${provider}: a folder without Git`, [look, { target: `${base}/binding?directory=%2Fp%2Fhome` }, { target: `${base}/binding` }, { target: `${base}/binding?directory=` }, { target: `${base}/repository-context?directory=%2Fp%2Fnothing` }, list({ directory: '/p/home' }), list({ directory: '/p/home', linked: '1', primaryRemote: undefined, repositoryId: undefined })], { files: all }));
}
// What a service does not have, and the sign-in of Git for a submodule.
for (const provider of ['gitlab', 'gitea', 'forgejo'] as const) {
  const one = account(provider, next());
  const paths = ['/discussions/answer', '/discussions/comment/delete', '/discussions/comment/update', '/discussions/comment', '/discussions/labels', '/discussions/state', '/discussions/update', '/pr/thread/reply', '/pr/thread/resolve'];
  out.push(scene(`${provider}: what it does not have`, [look, ...paths.flatMap((path, i) => [write(provider, one, path, `none-${i}`, { number: 3 }, { body: 'Words', threadId: 'T_1', commentId: 1, state: 'closed', labels: [], resolved: true, title: 'T' }), { method: 'POST', target: `${base}/${provider}${path}`, body: {} } as Step]), { target: `${base}/${provider}/nothing` }],
    { files: { ...repository({ origin: url(provider) }), ...signedIn([[provider, one]]) }, world: good(provider, one.user, one.login) }));
}
{
  const one = account('github', next());
  const wish: Record<string, Json> = { operation: 'configure', directory: '/p/project', expectedRepositoryId: '{{repository}}', expectedRevision: 1, expectedConfigRevision: '{{config}}', parentRemote: 'origin', expectedParentFingerprint: 'x', kind: 'submodule', path: 'lib', expectedEndpointFingerprint: 'y', transport: 'system', unverifiedConfirmed: true };
  const say = (more: Record<string, Json>): Step => ({ method: 'POST', target: `${base}/binding/auxiliary`, body: { ...wish, ...more } });
  out.push(scene('sign-in of a submodule', [look, say({}), say({ operation: 'remove' }), say({ kind: 'odd' }), say({ path: '../x' }), say({ path: '/x' }), say({ expectedRevision: 0 }), say({ unverifiedConfirmed: false }), say({ transport: 'https' }), say({ transport: 'anonymous' }), { method: 'POST', target: `${base}/binding/auxiliary`, body: [] }, { method: 'POST', target: `${base}/binding/auxiliary`, auth: 'none', body: wish }, { ...say({}), auth: 'device' }],
    { files: { ...repository({ origin: url('github') }), ...signedIn([['github', one]]) }, world: good('github', one.user, one.login) }));
}
// Addresses from before the five services had one API.
const old = ['/pr/status', '/repo/upstream', '/repo/branches', '/issues/list', '/issues/get', '/issues/comments', '/pulls/list', '/pulls/context', '/me', '/auth/status', '/auth/accounts'];
const hub = account('github', next());
out.push(scene('github: the old addresses', [...old.map((path) => ({ target: `/api/github${path}` })), ...['/pr/create', '/pr/update', '/pr/merge', '/pr/ready', '/auth/start', '/auth/complete', '/auth/token', '/auth/ssh-url', '/auth/activate', '/auth/cli', '/auth/gh-cli'].flatMap((path) => [{ method: 'POST', target: `/api/github${path}`, body: {} }, { method: 'POST', target: `/api/github${path}`, body: { accountId: hub.id, token: 'invented-old', disabled: true } }]), { method: 'POST', target: `${base}/github/auth/gh-cli`, body: { disabled: false } }, { method: 'DELETE', target: `/api/github/auth?accountId=${encodeURIComponent(hub.id)}` }],
  { files: signedIn([['github', hub]]), world: good('github', hub.user, hub.login) }));
for (const [name, content] of Object.entries({ broken: '{', list: [], old: { version: 1 }, 'a wrong account': { version: 5, providers: { gitlab: { instances: { 'https://gitlab.com': {} } }, github: { instances: {} } } } } as Record<string, Json>)) out.push(scene(`saved accounts, ${name}`, [...lists, ...providers.flatMap((provider) => [{ target: `${base}/${provider}/auth/status?${on(provider)}` }, { target: `${base}/${provider}/auth/accounts?${on(provider)}` }, { method: 'POST', target: `${base}/${provider}/auth/activate?${on(provider)}`, body: { accountId: 'x' } }])], { files: { 'data/source-control-auth.json': content, 'data/github-auth.json': content } }));
void clean; void query; void write;
export default process.env.RUN ? out.filter((item) => /^lists|who may|nobody signed|two accounts|token is added|bound, changed|leaves a bound|Git signs in|wrong context|old addresses|device sign-in/.test(item.name)) : out;
