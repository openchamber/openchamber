// `openchamber stop` in the middle of work: nothing of the server is left.
import { Person, Terminal, check, mark, newChat, fresh, note, openchamber, processes, program, prompt, state, until, written } from './kit.ts';

const s = state.read(), me = new Person(s.port);
await me.signIn(); await me.ready();
const terminal = new Terminal(me, 'left-open'); await terminal.create(); await terminal.attach(); await Bun.sleep(500); check(await terminal.echo() >= 0, 'a terminal is open');
const chat = await newChat(me), word = fresh('last');
await prompt(me, chat, program(word, [mark(word), { sh: 'sleep 300' }])); await until(() => written().includes(word)); await Bun.sleep(1000);
const list = () => processes().map((one) => `${one.home} ${one.pid}<${one.parent} ${one.exe.slice(-60)} ${one.args.slice(0, 50).trim()}`);
note('before stop', { list: list() });
const began = Date.now();
for (const home of ['home', 'far']) check((await openchamber(home, 'stop')).code === 0, `stop ${home}`);
await until(() => !processes().length, 15_000);
check(!processes().length, 'nothing is left', { list: list() }); note('stopped', { ms: Date.now() - began });
process.exit(0);
