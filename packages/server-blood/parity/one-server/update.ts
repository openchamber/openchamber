// The ordinary update by the command, in the middle of a turn with a message waiting in the queue.
//   bun update.ts [version]      without a version: `openchamber update`; with one: npm install of it and a restart
import { Person, check, control, count, ended, fresh, mark, messages, newChat, note, openchamber, command, opencodes, processes, program, project, prompt, serversOf, state, until, world, written } from './kit.ts';
import { createRelayTunnelClient } from '../../../ui/src/lib/relay/tunnel-client.ts';
import { keep, same, taken } from './kept.ts';

const version = process.argv[2], what = version ? `to ${version}` : 'update';
const s = state.read(), me = new Person(s.port), other = new Person(s.far);
check(await me.signIn(), 'signed in before'); await me.ready();
const before = await taken(me); keep(`before-${what.replace(' ', '-')}`, before);
const chat = await newChat(me), turn = fresh('held'), queued = fresh('waits');
await prompt(me, chat, program(turn, [mark(turn), { say: 'Held', parts: 1500, ms: 100 }]));
await until(() => written().includes(turn));
const text = program(queued, [mark(queued), { say: 'After' }]);
const put = await me.post(`/api/message-queue/sessions/${chat}/items`, { directory: project, item: { content: text, text, attachments: [], context: [], sendConfig: { providerID: 'fixture', modelID: 'local', agent: 'build' } } });
check(put.status === 200, 'a message waits in the queue', { text: put.text.slice(0, 200) });
const cookie = me.cookie;
for (const home of ['home', 'far']) {
  const done = version ? await command(home, ['/usr/bin/npm', 'install', '-g', `@openchamber/web@${version}`]) : await openchamber(home, 'update');
  check(done.code === 0, `${what} ${home}`);
  if (version) check((await openchamber(home, 'restart')).code === 0, `restart ${home}`);
}
check(await me.signIn(), 'the same password'); const cameBack = await me.ready(); check(cameBack >= 0, 'ready again', { cameBack });
check(await other.signIn() && await other.ready() >= 0, 'the second computer too');
const old = new Person(s.port); old.cookie = cookie; check((await old.get('/api/session?limit=1')).status === 200, 'who was signed in stays signed in');
const all = processes();
note('processes', { list: all.map((one) => `${one.home} ${one.pid}<${one.parent} ${one.exe.slice(-70)} ${one.args.slice(0, 40)}`) });
check(opencodes('home', all).length === 1 && opencodes('far', all).length === 1, 'one OpenCode each', { home: opencodes('home', all).length, far: opencodes('far', all).length });
note('servers', { n: serversOf('home', all).length, version: (await me.get('/health')).body?.openchamberVersion });
await until(async () => (await me.get('/api/openchamber/nodes')).body?.nodes?.[0]?.reach === 'online', 60_000);
same(before, await taken(me), what);
check(await ended(me, chat, queued, 90_000), 'the waiting message was answered after', { queue: (await me.get('/api/message-queue')).text.slice(0, 400), end: (await messages(me, chat)).slice(0, 800) });
check(written().filter((one) => one === queued).length === 1 && written().filter((one) => one === turn).length === 1, 'nothing was done twice');
check(count(await messages(me, chat), `Lab ${queued}`) === 1, 'the waiting message is in the chat once');
for (const one of s.chats.slice(0, 2)) { const word = fresh('next'); await prompt(me, one.id, program(word, [mark(word), { say: 'Next' }])); check(await ended(me, one.id, word), 'an old chat goes on'); }
const tunnel = createRelayTunnelClient({ ...s.phone });
const seen = await until(async () => (await Promise.race([tunnel.fetch('/api/session?limit=3', { headers: { authorization: `Bearer ${s.phone.token}` } }).catch(() => null), Bun.sleep(8000)]))?.status === 200, 40_000, 1000);
check(seen, 'the phone through the relay');
check((await me.post('/api/guests/svc/service/request', { method: 'GET', path: '/state' })).status === 200, 'the extension with its service');
void control; void world;
process.exit(0);
