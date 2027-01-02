// What goes wrong in a day, one thing after another, while day.ts works beside it.
//   bun faults.ts <minutes between faults> [fault ...]
import { appendFileSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRelayTunnelClient } from '../../../ui/src/lib/relay/tunnel-client.ts';
import { Person, check, control, count, ended, fresh, mark, messages, newChat, note, openchamber, opencodes, processes, program, project, prompt, root, serversOf, state, until, world, written } from './kit.ts';

const gap = Number(process.argv[2] ?? 8) * 60_000, asked = process.argv.slice(3);
const s = state.read(), me = new Person(s.port), e = encodeURIComponent, far = `/nodes/${s.node}${project}`;
const farHead = { 'x-opencode-directory': e(far), 'x-opencode-directory-encoding': 'uri' };
const kill = (rows: { pid: number }[]) => { for (const one of rows) try { process.kill(one.pid, 'SIGKILL'); } catch { /* gone */ } };
const gone = (rows: { pid: number }[]) => until(() => { const now = new Set(processes().map((one) => one.pid)); return rows.every((one) => !now.has(one.pid)); }, 20_000, 50);
const server = (home = 'home') => { const all = processes(), open = new Set(opencodes(home, all).map((one) => one.parent)); const rows = serversOf(home, all); return { rows, worker: rows.filter((one) => open.has(one.pid) || /libexec\/server$/.test(one.exe)) }; };
const phone = async () => { const tunnel = createRelayTunnelClient({ ...s.phone }); try { return (await Promise.race([tunnel.fetch('/api/session?limit=3', { headers: { authorization: `Bearer ${s.phone.token}` } }), Bun.sleep(8000)]))?.status === 200; } catch { return false; } finally { tunnel.close?.(); } };
const farWorks = async () => (await me.ask('GET', `/api/fs/list?path=${e(far)}`, undefined, farHead, 8000)).status === 200;

type Fault = { name: string; break: () => Promise<unknown>; mend?: () => Promise<unknown>; lasts?: number; keeps: boolean; here?: boolean };
const faults: Fault[] = [
  { name: 'server killed', keeps: true, break: async () => { const { worker } = server(); kill(worker); await gone(worker); },
    // Before, nobody started a killed server again but the person.
    mend: async () => { if (await until(() => server().rows.length, 1000) === null) await openchamber('home', 'serve', '--port', String(s.port), '--ui-password', 'one-server-lab'); } },
  { name: 'relay cut', keeps: true, here: true, lasts: 60_000, break: () => control('relay', { up: false }), mend: () => control('relay', { up: true }) },
  { name: 'second computer away', keeps: true, here: true, lasts: 60_000, break: () => control('door', { mode: 'closed' }), mend: () => control('door', { mode: 'open' }) },
  { name: 'OpenCode restarted', keeps: false, break: () => me.ask('POST', '/api/config/reload', {}, {}, 120_000).then((reply) => note('reload', { status: reply.status, ms: reply.ms, text: reply.text.slice(0, 200) })) },
  { name: 'second computer silent', keeps: true, here: true, lasts: 90_000, break: () => control('door', { mode: 'silent' }), mend: () => control('door', { mode: 'open' }) },
  { name: 'server and its watcher killed', keeps: true, lasts: 3000, break: async () => { const { rows } = server(); kill(rows); await gone(rows); }, mend: () => openchamber('home', 'serve', '--port', String(s.port), '--ui-password', 'one-server-lab') },
  { name: 'restart', keeps: false, break: () => openchamber('home', 'restart') },
  { name: 'OpenCode killed', keeps: false, break: async () => { const rows = opencodes('home'); kill(rows); await gone(rows); } },
  { name: 'second computer killed', keeps: true, here: true, break: async () => { const { worker } = server('far'); kill(worker); await gone(worker); } },
];
const fault = path.join(root, 'fault'), over = () => existsSync(path.join(root, 'day-ended')) || existsSync(path.join(root, 'stop-day'));
await me.signIn();
const round = asked.length ? faults.filter((one) => asked.some((name) => one.name === name.replaceAll('_', ' '))) : faults;
for (let i = 0; i < round.length && !over(); i += 1) {
  const one = round[i]; if (!one) continue;
  await Bun.sleep(i || !asked.length ? gap : 0); if (over()) break;
  const chat = await newChat(me), word = fresh('probe'), id = opencodes('home')[0]?.pid, pty = processes().filter((row) => row.home === 'home').length;
  // Work before, a long answer, and work after it: what was done stays done, the rest goes on or ends with a word.
  await prompt(me, chat, program(word, [mark(`${word}-first`), { sh: `sleep 12; echo ${word}-second >> ${root}/ledger.txt` }, { say: 'Probe', parts: 100, ms: 100 }]));
  await until(() => written().includes(`${word}-first`));
  const began = Date.now(); writeFileSync(fault, one.name);
  note('fault', { name: one.name, processes: pty });
  await one.break(); if (one.lasts) await Bun.sleep(one.lasts);
  if (one.here) { const reply = await me.get('/api/session?limit=5'); check(reply.status === 200 && reply.ms < 2000, `${one.name}: this server answers as always`, { status: reply.status, ms: reply.ms }); }
  const mended = Date.now(); await one.mend?.();
  const up = await me.ready(); const ready = Date.now() - mended;
  check(up >= 0, `${one.name}: ready`);
  // A killed OpenCode is noticed a little later, and /health says ready until then. The old server did the same.
  await until(() => opencodes('home').length === 1, 60_000);
  const list = opencodes('home'); check(list.length === 1, `${one.name}: one OpenCode`, { list });
  if (one.keeps) check(list[0]?.pid === id, `${one.name}: the same OpenCode`, { was: id, is: list[0]?.pid });
  const done = one.keeps ? await ended(me, chat, word, 60_000) : await until(async () => /interrupted|\.end/i.test(await messages(me, chat)), 30_000);
  const text = await messages(me, chat);
  check(done, `${one.name}: the turn ${one.keeps ? 'went on to its end' : 'ended with a word'}`, { chat, text: text.slice(0, 900) });
  for (const part of ['-first', '-second']) { const n = written().filter((row) => row === word + part).length; check(part === '-first' || one.keeps ? n === 1 : n < 2, `${one.name}: work ${part} done once`, { n }); }
  check(count(text, `Lab ${word}`) === 1, `${one.name}: the message is there once`, { n: count(text, `Lab ${word}`) });
  const next = fresh('after'); await prompt(me, chat, program(next, [mark(next), { say: 'After' }])); check(await ended(me, chat, next), `${one.name}: the chat goes on`);
  const phoneBack = await until(phone, 90_000, 500) ? Date.now() - mended : -1, farBack = await until(farWorks, 90_000, 500) ? Date.now() - mended : -1;
  check(phoneBack >= 0, `${one.name}: the phone is back`); check(farBack >= 0, `${one.name}: the second computer is back`);
  note('mended', { name: one.name, readyMs: ready, phoneBack, farBack, allMs: Date.now() - began, processes: processes().filter((row) => row.home === 'home').length });
  await Bun.sleep(45_000); // turns begun before the fault
  rmSync(fault, { force: true }); appendFileSync(path.join(root, 'faults.jsonl'), `${JSON.stringify({ name: one.name, from: began - 20_000, mended, to: Date.now() })}\n`);
  check(opencodes('home').length === 1 && opencodes('far').length === 1, `${one.name}: one OpenCode each, later`);
}
void world; process.exit(0);
