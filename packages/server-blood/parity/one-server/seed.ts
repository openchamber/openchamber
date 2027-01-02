// A life on the published server: installs it with npm, fills the profile and leaves work in progress.
//   ONE_ROOT=... bun seed.ts <source repository for the big project>
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRelayTunnelClient } from '../../../ui/src/lib/relay/tunnel-client.ts';
import { svc } from '../extensions/fixtures.ts';
import { MODEL, PASSWORD, Person, big, check, command, control, ended, fresh, git, mark, messages, newChat, note, openchamber, prefix, processes, program, project, prompt, put, root, state, until, world, written } from './kit.ts';

const source = process.argv[2] ?? '';
const PORT = 21800, FAR = 21900;
const idOf = (place: string) => `path_${Buffer.from(place).toString('base64url')}`;
mkdirSync(project, { recursive: true }); mkdirSync(path.join(root, 'tmp'), { recursive: true });

// --- repositories: a small one and a big one with LFS and a remote
const provider = JSON.stringify({ model: 'fixture/local', permission: { '*': 'allow' }, providers: { fixture: { name: 'Fixture', package: 'aisdk:@ai-sdk/openai-compatible', settings: { baseURL: `http://127.0.0.1:${world.model}/v1`, apiKey: 'fixture' }, models: { local: { modelID: 'local', name: 'Local' } } } } });
for (const home of ['home', 'far']) {
  put(path.join(root, home, '.config/opencode/opencode.json'), provider);
  put(path.join(root, home, '.gitconfig'), '[user]\n\tname = Lab\n\temail = lab@example.com\n[init]\n\tdefaultBranch = main\n[filter "lfs"]\n\tclean = git-lfs clean -- %f\n\tsmudge = git-lfs smudge -- %f\n\tprocess = git-lfs filter-process\n\trequired = true\n[protocol "file"]\n\tallow = always\n');
}
if (!existsSync(path.join(project, '.git'))) {
  put(path.join(project, 'README.md'), '# Shop\n'); put(path.join(project, 'src/app.ts'), 'export const one = 1;\n');
  git(project, 'init', '-q'); git(project, 'add', '.'); git(project, 'commit', '-qm', 'one');
}
if (!existsSync(path.join(big, '.git'))) {
  execFileSync('git', ['clone', '-q', '--depth', '400', `file://${source}`, big]);
  git(big, 'checkout', '-qB', 'main'); git(big, 'lfs', 'track', '*.psd'); mkdirSync(path.join(big, 'art'));
  for (let i = 0; i < 12; i += 1) writeFileSync(path.join(big, `art/a${i}.psd`), crypto.getRandomValues(new Uint8Array(65_536)).toString().slice(0, 200_000));
  git(big, 'add', '.'); git(big, 'commit', '-qm', 'art');
  execFileSync('git', ['init', '-q', '--bare', `${big}.git`]);
  execFileSync('git', ['-C', `${big}.git`, 'config', 'receive.shallowUpdate', 'true']);
  git(big, 'remote', 'set-url', 'origin', `http://127.0.0.1:${world.git}/big.git`);
  git(big, 'push', '-q', '-u', 'origin', 'main');
}
note('repositories', { files: git(big, 'ls-files').split('\n').length, lfs: git(big, 'lfs', 'ls-files').split('\n').length - 1 });

// --- the published server, as a person installs it
for (const home of ['home', 'far']) if (!existsSync(path.join(prefix(home), 'bin/openchamber'))) check((await command(home, ['/usr/bin/npm', 'install', '-g', '@openchamber/web@2.12.1'])).code === 0, 'npm installs 2.12.1');
check((await openchamber('far', 'serve', '--port', String(FAR), '--ui-password', PASSWORD)).code === 0, 'the second computer serves');
check((await openchamber('home', 'serve', '--port', String(PORT), '--ui-password', PASSWORD)).code === 0, 'the server serves');
await control('door', { port: FAR, mode: 'open' });
const me = new Person(PORT), other = new Person(FAR);
note('ready', { here: await me.ready(), far: await other.ready() });
check(await me.signIn() && await other.signIn(), 'the password signs in');
note('processes', { list: processes().map((one) => `${one.home} ${one.pid}<${one.parent} ${one.exe} ${one.args.slice(0, 60)}`) });

// --- the profile
const P = idOf(project), B = idOf(big);
const settings = await me.put('/api/config/settings', { projects: [{ id: P, path: project, label: 'Shop' }, { id: B, path: big, label: 'Big' }], projectAdditions: { [P]: 0, [B]: 0 }, activeProjectId: P, showReasoningTraces: true, sendOnEnter: false });
check(settings.status === 200, 'settings', { status: settings.status, text: settings.text.slice(0, 200) });
await other.put('/api/config/settings', { projects: [{ id: P, path: project, label: 'Shop' }], projectAdditions: { [P]: 0 }, activeProjectId: P });
const chats: { id: string; word: string }[] = [];
for (let i = 0; i < 6; i += 1) {
  const word = fresh('old'), id = await newChat(me, i % 2 ? big : project);
  const sent = await prompt(me, id, program(word, [mark(word), { say: 'Done' }]));
  if (sent.status >= 300) note('prompt', { status: sent.status, text: sent.text.slice(0, 300) });
  check(await ended(me, id, word), `old chat ${i} answers`, { end: (await messages(me, id)).slice(-600) });
  chats.push({ id, word });
}
const own = fresh('own'), lead = fresh('lead'), led = await newChat(me);
await prompt(me, led, program(lead, [{ tool: 'openchamber', args: { action: 'session.create', parameters: { title: 'Kept owner', ownWork: true, prompt: program(own, [mark(own), { say: 'Owner done' }]) } } }, { say: 'Given' }]));
check(await ended(me, led, lead) && await until(() => written().includes(own)), 'a chat of its own did its work', { end: (await messages(me, led)).slice(0, 1500) });
const at = `/api/project-context/${P}`, keep: Record<string, string> = {};
for (const [name, reply] of Object.entries({
  note: await me.post(`${at}/notes`, { body: 'Kept note' }), todo: await me.post(`${at}/todos`, { text: 'Kept todo' }), plan: await me.post(`${at}/plans`, { title: 'Kept plan', body: '# Kept plan\n\n- [ ] one\n' }),
  draft: await me.put('/api/session-drafts/one', { directory: project, text: 'Kept draft' }),
  folders: await me.post('/api/session-folders', { version: 1, foldersMap: { [project]: [{ id: 'f1', name: 'Kept folder', sessionIds: [chats[0]?.id], createdAt: 1700000000000 }] }, collapsedFolderIds: [], updatedAt: Date.now() }),
  prompt: await me.put('/api/magic-prompts/kept', { text: 'Kept magic' }),
})) check(reply.status < 300, `saved: ${name}`, { status: reply.status, text: reply.text.slice(0, 200) });
const execution = { prompt: program('schedule', [{ sh: `echo schedule-$(date +%s) >> ${root}/schedule.txt` }, { say: 'Ran' }]), providerID: MODEL.providerID, modelID: MODEL.id };
for (const [name, enabled, schedule] of [['Every minute', true, { kind: 'cron', cron: '* * * * *', timezone: 'UTC' }], ['Daily', false, { kind: 'daily', times: ['23:50'], timezone: 'Europe/Kyiv' }], ['Weekly', true, { kind: 'weekly', weekdays: [1], times: ['09:00'], timezone: 'UTC' }]] as const) {
  const reply = await me.put(`/api/projects/${P}/scheduled-tasks`, { task: { name, enabled, schedule, execution } });
  check(reply.status < 300, `schedule ${name}`, { status: reply.status, text: reply.text.slice(0, 300) }); keep[name] = reply.body?.task?.id;
}
// --- an extension with a service, from a folder
for (const [file, text] of Object.entries(svc('svc'))) if (typeof text === 'string') put(path.join(root, 'work/svc', file.replace(/^.*?svc\//, '')), text); else if (text) put(path.join(root, 'work/svc', file.replace(/^.*?svc\//, '')), text.text);
const installed = await me.post('/api/guests', { path: path.join(root, 'work/svc') });
check(installed.status < 300, 'extension installed', { status: installed.status, text: installed.text.slice(0, 300) });
const allowed = await me.put('/api/guests/svc/capabilities', { granted: ['service', 'inlineWidgets', 'marks'] });
const served = await me.post('/api/guests/svc/service/request', { method: 'GET', path: '/echo' });
check(served.status === 200, 'extension service answers', { allowed: allowed.text.slice(0, 200), status: served.status, text: served.text.slice(0, 300) });
// --- a device: paired with a link, then through the relay
const link = (await me.post('/api/client-auth/pairing/sessions', { label: 'Phone', clientName: 'Phone', allowedClientKinds: ['mobile'], includeRelay: true })).body;
const way = link?.server?.candidates?.find((one: { type: string }) => one.type === 'relay');
const joined = await me.ask('POST', '/api/client-auth/pairing/redeem', { pairingId: link?.pairing?.id, secret: link?.pairing?.secret, clientKind: 'mobile', deviceName: 'Pixel' });
check(joined.body?.clientToken && way, 'phone paired', { text: joined.text.replace(/oc_client_\w+/g, '***').slice(0, 200), ways: link?.server?.candidates?.map((one: { type: string }) => one.type) });
const phone = { relayUrl: way?.relayUrl, serverId: way?.serverId, hostEncPubJwk: way?.hostEncPubJwk, grant: way?.grant, token: joined.body?.clientToken };
if (way) {
  const tunnel = createRelayTunnelClient({ ...phone });
  const reply = await Promise.race([tunnel.fetch('/api/session?limit=3', { headers: { authorization: `Bearer ${phone.token}` } }), Bun.sleep(15_000)]);
  check(reply?.status === 200, 'phone through the relay', { status: reply?.status }); tunnel.close?.();
}
// --- the second computer
const added = await me.post('/api/openchamber/nodes', { method: 'password', url: `http://127.0.0.1:${world.door}`, password: PASSWORD });
const node = added.body?.node?.id ?? '';
check(node, 'second computer added', { status: added.status, text: added.text.slice(0, 300) });
await me.ask('PATCH', `/api/openchamber/nodes/${node}`, { agents: true });
state.save({ port: PORT, far: FAR, chats, keep, phone, node, P, B });
process.exit(0);
