// A working day on one server: everything a person uses, all the time, in several windows at once.
//   ONE_ROOT=... bun day.ts <minutes> [--common]     --common leaves out what 2.12.1 did not have yet
// Every piece of work writes its own word once into ledger.txt. expected.jsonl says which words must be there.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRelayTunnelClient } from '../../../ui/src/lib/relay/tunnel-client.ts';
import { type Any, type Reply, Person, Terminal, Window, big, check, count, ended, fail, fresh, mark, messages, newChat, note, opencodes, processes, program, project, prompt, root, serversOf, spread, state, until, world, written } from './kit.ts';

const minutes = Number(process.argv[2] ?? 10), common = process.argv.includes('--common');
const saved = state.read();
const me = new Person(saved.port), phoneKey = saved.phone;
await me.signIn();
if (!common) await me.put('/api/config/settings', { agentWorkflowToolEnabled: true });
const stopAt = Date.now() + minutes * 60_000;
const running = () => Date.now() < stopAt && !existsSync(path.join(root, 'stop-day'));
// While a fault is made on purpose, requests may fail. What they asked for is still checked.
const trouble = () => existsSync(path.join(root, 'fault'));
const e = encodeURIComponent;
const far = `/nodes/${saved.node}${project}`;
const at = (directory: string) => ({ 'x-opencode-directory': e(directory), 'x-opencode-directory-encoding': 'uri' });

const times = new Map<string, number[]>();
const failures = new Map<string, number>();
const time = (name: string, ms: number) => { const list = times.get(name) ?? []; list.push(ms); times.set(name, list); };
const timed = async (name: string, what: Promise<Reply>, fine = [200]): Promise<Reply> => {
  const reply = await what; time(name, reply.ms);
  if (!fine.includes(reply.status)) { failures.set(name, (failures.get(name) ?? 0) + 1); note(trouble() ? 'refused-in-trouble' : 'REFUSED', { name, status: reply.status, text: reply.text.slice(0, 240), ms: Math.round(reply.ms) }); }
  return reply;
};
const expect = (row: { word: string; chat?: string; kind: string; sent: boolean }) => appendFileSync(path.join(root, 'expected.jsonl'), `${JSON.stringify({ at: Date.now(), ...row })}\n`);
const loop = async (name: string, every: number, turn: (n: number) => Promise<void>) => {
  await Bun.sleep(Math.random() * every);
  for (let n = 0; running(); n += 1) {
    const began = Date.now();
    try { await turn(n); } catch (error) { note(trouble() ? 'loop-in-trouble' : 'LOOP', { name, error: String(error).slice(0, 300) }); }
    await Bun.sleep(Math.max(50, every - (Date.now() - began)));
  }
};
// One turn of a chat: sent, answered, its work done once.
const turn = async (kind: string, who: Person, chat: string, steps = [] as Any[], tail: object = { say: 'Done', parts: 25, ms: 80 }, wait = 90_000): Promise<string> => {
  const word = fresh(kind), began = Date.now();
  const sent = await timed(`prompt ${kind}`, prompt(who, chat, program(word, [mark(word), ...steps, tail])));
  expect({ word, chat, kind, sent: sent.status === 200 });
  if (sent.status !== 200) return word;
  const done = await ended(who, chat, word, wait);
  if (done) time(`turn ${kind}`, Date.now() - began); else note(trouble() ? 'unfinished-in-trouble' : 'UNFINISHED', { kind, chat, word });
  return word;
};
const work: Promise<void>[] = [];
const does = (...args: Parameters<typeof loop>) => work.push(loop(...args));

// --- chats with tools
let long = '', many = '', kids = '';
does('long chat', 15_000, async (n) => { long ||= await newChat(me); await turn('long', me, long, [{ tool: 'read', args: { path: `${project}/README.md` } }, { tool: 'write', args: { path: `${project}/src/long${n % 20}.ts`, content: `export const n = ${n};\n`.repeat(50) } }]); });
does('fresh chats', 12_000, async (n) => { if (n % 8 === 0 || !many) many = await newChat(me, big) || many; await turn('big', me, many, [{ tool: 'grep', args: { pattern: 'createRelay', path: `${big}/packages/ui/src/lib`, limit: 20 } }, { sh: `cd ${big} && git status --short | head -5; seq 1 2000` }]); });
does('subagents', 45_000, async (n) => {
  if (n % 6 === 0 || !kids) kids = await newChat(me) || kids;
  const words = [fresh('kid'), fresh('kid')];
  for (const word of words) expect({ word, kind: 'kid', sent: true });
  await turn('parent', me, kids, words.map((word) => ({ tool: 'subagent', args: { agent: 'general', description: 'Lab kid', prompt: program(word, [mark(word), { say: 'Kid done', parts: 15, ms: 100 }]) } })));
  const back = await until(async () => { const text = await messages(me, kids); return words.every((word) => text.includes(`${word}.end`)); }, 60_000, 500);
  if (!back) note(trouble() ? 'unfinished-in-trouble' : 'UNFINISHED', { kind: 'kid', chat: kids, words });
});
// --- two messages wait in the queue while the chat is busy
does('queue', 50_000, async () => {
  const chat = await newChat(me), first = fresh('busy'), words = [fresh('queued'), fresh('queued')];
  const sent = await timed('prompt busy', prompt(me, chat, program(first, [mark(first), { say: 'Busy', parts: 40, ms: 100 }])));
  expect({ word: first, chat, kind: 'busy', sent: sent.status === 200 });
  for (const word of words) {
    const text = program(word, [mark(word), { say: 'Queued', parts: 5 }]);
    const put = await timed('enqueue', me.post(`/api/message-queue/sessions/${chat}/items`, { directory: project, item: { content: text, text, attachments: [], context: [], sendConfig: { providerID: 'fixture', modelID: 'local', agent: 'build' } } }));
    expect({ word, chat, kind: 'queued', sent: put.status === 200 });
  }
  if (!await ended(me, chat, words[1] ?? '', 90_000)) note(trouble() ? 'unfinished-in-trouble' : 'UNFINISHED', { kind: 'queued', chat, words });
  else { const order = written().filter((word) => [first, ...words].includes(word)); if (order.join() !== [first, ...words].join()) note(trouble() ? 'order-in-trouble' : 'ORDER', { order, words: [first, ...words] }); }
});
// --- a lead with sessions of their own, and workflows
const given = (word: string, title: string) => common
  ? { tool: 'openchamber', args: { action: 'session.create', parameters: { title, ownWork: true, prompt: program(word, [mark(word), { say: 'Owner done', parts: 20, ms: 200 }]) } } }
  : { tool: 'openchamber', args: { action: 'session.create', parameters: { title, authority: 'Everything in this folder', outcome: program(word, [mark(word), { sh: 'sleep 3; echo slept' }, { tool: 'openchamber_report', args: { action: 'report.send', parameters: { state: 'done', summary: `Finished ${word}` } } }, { say: 'Owner done', parts: 20, ms: 100 }]) } } };
does('lead', 150_000, async (n) => {
  const chat = await newChat(me), words = [fresh('owner'), fresh('owner')];
  for (const word of words) expect({ word, kind: 'owner', sent: true });
  const lead = await turn('lead', me, chat, words.map((word, i) => given(word, `Owner ${n}.${i}`)));
  const began = Date.now();
  const back = await until(async () => { const text = await messages(me, chat); return words.every((word) => text.includes(common ? `${word}.end` : `Finished ${word}`)); }, 120_000, 500);
  if (back) time('lead hears', Date.now() - began); else note(trouble() ? 'unfinished-in-trouble' : 'UNFINISHED', { kind: 'lead', chat, lead, words, end: (await messages(me, chat)).slice(0, 1200) });
});
if (!common) does('workflow', 120_000, async (n) => {
  const chat = await newChat(me), words = [fresh('flow'), fresh('flow'), fresh('flow')];
  const agent = (word?: string) => `agent(${JSON.stringify(program(word ?? '', [mark(word ?? ''), { say: 'Agent done', parts: 10 }]))})`;
  const script = `export const meta = { name: 'lab-${n}', description: 'One sentence', phases: ['Work'] }\nconst a = await parallel([() => ${agent(words[0])}, () => ${agent(words[1])}])\nconst b = await ${agent(words[2])}\nreturn a.length + String(b).length`;
  for (const word of words) expect({ word, kind: 'flow', sent: true });
  await turn('flow-chat', me, chat, [{ tool: 'openchamber_workflow', args: { action: 'workflow.run', parameters: { script } } }]);
  const run = await until(async () => (await me.get(`/api/openchamber/workflows?sessionId=${chat}`)).body?.runs?.[0], 30_000);
  if (!run) { note(trouble() ? 'unfinished-in-trouble' : 'UNFINISHED', { kind: 'flow', chat, why: 'no run', end: (await messages(me, chat)).slice(0, 1500) }); return; }
  const id = run.id ?? run.runId;
  await timed('workflow approve', me.post(`/api/openchamber/workflows/${id}/approve`), [200, 202, 409]);
  const began = Date.now();
  const end = await until(async () => { const how = (await me.get(`/api/openchamber/workflows?sessionId=${chat}`)).body?.runs?.[0]?.state; return ['completed', 'failed', 'stopped'].includes(how) ? how : null; }, 150_000, 1000);
  if (end === 'completed') time('workflow', Date.now() - began); else note(trouble() ? 'unfinished-in-trouble' : 'UNFINISHED', { kind: 'flow', id, end, now: (await me.get(`/api/openchamber/workflows/${id}`)).text.slice(0, 1200) });
});
// --- files and Git with LFS in the big repository
const q = `directory=${e(big)}`;
does('git', 9000, async (n) => {
  const name = n % 3 ? `lab/n${n % 50}.txt` : `art/n${n % 30}.psd`;
  if (n % 3) await timed('file write', me.ask('POST', '/api/fs/write', { path: `${big}/${name}`, content: `${fresh('line')}\n`.repeat(200) }, at(big)));
  else await timed('file upload', me.ask('POST', `/api/fs/upload?path=${e(`${big}/${name}`)}&overwrite=true`, crypto.getRandomValues(new Uint8Array(65_000)), { ...at(big), 'content-type': 'application/octet-stream' }));
  await timed('git status', me.get(`/api/git/status?${q}`));
  await timed('git stage', me.post(`/api/git/stage?${q}`, { paths: [name] }));
  await timed('git diff', me.get(`/api/git/diff?${q}&path=${e(name)}&staged=true`));
  await timed('git commit', me.post(`/api/git/commit?${q}`, { message: `lab ${n}`, files: [name] }));
  await timed('git log', me.get(`/api/git/log?${q}&maxCount=30`));
  if (n % 6 === 5) {
    const context = (await me.get(`/api/source-control/repository-context?${q}`)).body, binding = (await me.get(`/api/source-control/binding?${q}`)).body, remote = context?.remotes?.[0]?.fetch;
    const plan = await timed('git push plan', me.post(`/api/git/network-operations?${q}`, { operation: 'push', directory: big, repositoryId: context?.repositoryId, bindingRevision: binding?.revision ?? 0, configRevision: context?.configRevision, remote: { name: 'origin', endpoint: { displayUrl: remote?.displayUrl, fingerprint: remote?.fingerprint } }, transportMode: 'system', sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/main' }), [200, 201, 202]);
    const id = plan.body?.operationId;
    if (id) { const done = await timed('git push', me.post(`/api/git/network-operations/${id}/execute?${q}`, {}), [200, 202]); if (n % 30 === 5) note('push', { text: done.text.slice(0, 400) }); }
  }
});
does('files', 6000, async (n) => {
  await timed('list', me.ask('GET', `/api/fs/list?path=${e(`${big}/packages`)}`, undefined, at(big)));
  await timed('read', me.ask('GET', `/api/fs/read?path=${e(`${big}/CHANGELOG.md`)}`, undefined, at(big)));
  await timed('search', me.get(`/api/fs/search?${q}&q=terminal${n % 7}&limit=50`));
  if (n % 3 === 0) await timed('find in files', me.get(`/api/fs/find-in-files?${q}&query=createRelay`));
});
// --- what a window asks for while somebody works
does('reads', 4000, async () => {
  await Promise.all([timed('health', me.get('/health')), timed('chat list', me.get('/api/session?limit=50')), timed('active', me.get('/api/session/active')), timed('settings', me.get('/api/config/settings')), timed('knowledge', me.get(`/api/project-context/${saved.P}`)),
    timed('machines', me.get('/api/openchamber/nodes')), timed('queue', me.get('/api/message-queue')), timed('schedules', me.get(`/api/projects/${saved.P}/scheduled-tasks`)), timed('extensions', me.get('/api/guests')), ...(long ? [timed('long chat', me.get(`/api/session/${long}/message?limit=50`))] : [])]);
});
does('knowledge', 30_000, async (n) => { await timed('todo', me.post(`/api/project-context/${saved.P}/todos`, { text: `Todo ${n}` }), [200, 201]); await timed('draft', me.put(`/api/session-drafts/d${n % 5}`, { directory: project, text: `Draft ${n}` })); });
does('extension', 7000, async () => { await timed('extension service', me.post('/api/guests/svc/service/request', { method: 'GET', path: '/state' })); });
does('speech', 20_000, async (n) => { await timed('speech', me.post('/api/tts/speak', { text: `Sentence number ${n}.`, baseURL: `http://127.0.0.1:${world.model}/v1`, voice: 'nova', apiKey: 'lab' })); });
// --- terminals, here and on the second computer
const terminals = [new Terminal(me, 'lab-one'), new Terminal(me, 'lab-two', big), new Terminal(me, 'lab-far', far, `?directory=${e(far)}`)];
terminals.forEach((one, i) => does(`terminal ${one.id}`, 3000, async () => {
  if (!one.open) { if (!(await one.create({}, i === 2 ? at(far) : {})).body?.sessionId || !await one.attach()) { note(trouble() ? 'refused-in-trouble' : 'REFUSED', { name: one.id }); return; } await Bun.sleep(300); }
  const ms = await one.echo();
  if (ms >= 0) time(i === 2 ? 'terminal far' : 'terminal', ms); else { note(trouble() ? 'refused-in-trouble' : 'REFUSED', { name: `${one.id} echo` }); one.detach(); }
}));
does('noisy terminal', 60_000, async (n) => {
  const noisy = new Terminal(me, `noisy-${n}`); await timed('terminal create', noisy.create({ mode: 'command', command: 'for i in $(seq 1 400); do echo "line $i $(date +%N) ....................................................."; sleep 0.1; done', shell: 'sh' }));
  await noisy.attach(); await Bun.sleep(42_000); if (!noisy.text.includes('line 400')) note(trouble() ? 'refused-in-trouble' : 'REFUSED', { name: 'noisy terminal', end: noisy.text.slice(-200) });
  noisy.detach(); await timed('terminal kill', me.post('/api/terminal/force-kill', { sessionId: noisy.id }));
});
// --- the second computer: a chat, its files, a site
let farChat = '';
does('far chat', 40_000, async (n) => {
  if (n % 10 === 0 || !farChat) farChat = (await me.ask('POST', '/api/session', { location: { directory: far }, model: { providerID: 'fixture', id: 'local' } }, at(far))).body?.data?.id ?? '';
  if (farChat) await turn('far', me, farChat); else note(trouble() ? 'refused-in-trouble' : 'REFUSED', { name: 'far chat' });
});
let site = '';
does('site', 8000, async () => {
  if (!site) site = (await timed('site open', me.post('/api/openchamber/nodes/preview-listeners', { directory: far, port: world.site }))).body?.url ?? '';
  const page = site ? await fetch(`${site}/page`, { signal: AbortSignal.timeout(15_000) }).then((reply) => reply.text()).catch(String) : 'none';
  if (page !== 'site /page') { note(trouble() ? 'refused-in-trouble' : 'REFUSED', { name: 'site', page: page.slice(0, 200) }); site = ''; }
  await timed('far files', me.ask('GET', `/api/fs/list?path=${e(far)}`, undefined, at(far)));
});
// --- a phone through the relay
const tunnel = createRelayTunnelClient({ ...phoneKey });
const phone = new Person(saved.port, phoneKey.token);
phone.ask = async (method, where, body, more = {}, wait = 60_000) => {
  const began = performance.now(), init: RequestInit = { method, headers: { authorization: `Bearer ${phoneKey.token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...more } };
  if (body !== undefined) init.body = JSON.stringify(body);
  try { const reply = await Promise.race([tunnel.fetch(where, init as Any), Bun.sleep(wait).then(() => { throw new Error('no answer through the relay'); })]); const text = await reply.text(); let parsed: Any; try { parsed = JSON.parse(text); } catch { /* text */ } return { status: reply.status, body: parsed, text, headers: reply.headers, ms: performance.now() - began }; } catch (error) { return { status: 0, body: undefined, text: String(error), headers: new Headers(), ms: performance.now() - began }; }
};
let phoneChat = '';
does('phone', 20_000, async (n) => { await timed('phone list', phone.get('/api/session?limit=20')); if (n % 2 === 0) { if (n % 20 === 0 || !phoneChat) phoneChat = await newChat(phone); await turn('phone', phone, phoneChat); } });
// --- windows
const list: Window[] = ['/api/global/event/ws', '/api/global/event/ws?scopedGaps=1', `/api/event/ws?directory=${e(project)}`, '/api/event', '/api/event'].map((where, i) => new Window(me, where, `${i} ${where.slice(0, 24)}`));
does('a window opened and closed', 25_000, async (n) => { const one = new Window(me, n % 2 ? '/api/event' : '/api/global/event/ws', 'short'); await Bun.sleep(20_000); if (!one.events) note(trouble() ? 'refused-in-trouble' : 'REFUSED', { name: 'short window heard nothing' }); one.close(); });
// --- measurements, once a minute
const before = new Map<number, number>();
let minute = 0;
const measure = () => {
  const all = processes(), sum = (rows: typeof all) => ({ n: rows.length, pids: rows.map((one) => one.pid).slice(0, 4), mb: Math.round(rows.reduce((total, one) => total + one.rss, 0) / 1024), threads: rows.reduce((total, one) => total + one.threads, 0), files: rows.reduce((total, one) => total + one.files, 0), cpu: Math.round(rows.reduce((total, one) => total + Math.max(0, one.ticks - (before.get(one.pid) ?? one.ticks)), 0) / 0.6) / 100 });
  const row = { at: new Date().toISOString(), minute, server: sum(serversOf('home', all)), opencode: sum(opencodes('home', all)), farServer: sum(serversOf('far', all)), farOpencode: sum(opencodes('far', all)), all: sum(all),
    windows: list.map((one) => one.take()), times: Object.fromEntries([...times].map(([name, ms]) => [name, spread(ms)])), failures: Object.fromEntries(failures), words: written().length };
  for (const one of all) before.set(one.pid, one.ticks);
  appendFileSync(path.join(root, 'metrics.jsonl'), `${JSON.stringify(row)}\n`);
  if (minute % 5 === 0) note('minute', { minute, server: row.server, opencode: row.opencode, all: row.all.n, late: row.windows[0]?.late, echo: row.times.terminal });
  if (row.opencode.n !== 1 && !trouble()) fail('OpenCode processes', { list: opencodes('home', all) });
  times.clear(); failures.clear(); minute += 1;
};
measure();
for (let next = Date.now() + 60_000; running(); next += 60_000) { while (Date.now() < next && running()) await Bun.sleep(200); measure(); }
await Promise.race([Promise.all(work), Bun.sleep(150_000)]);
for (const one of [...list]) one.close();
for (const one of terminals) { one.detach(); await me.post('/api/terminal/force-kill', { sessionId: one.id }, one.id === 'lab-far' ? at(far) : {}); }
measure();
writeFileSync(path.join(root, 'day-ended'), new Date().toISOString());
check(count(readFileSync(path.join(root, 'drive.jsonl'), 'utf8'), '"kind":"REFUSED"') === 0, 'nothing was refused outside of trouble');
process.exit(0);
