#!/usr/bin/env node
// Stands in for the OpenCode program when the process itself is under test. `/p/program.json` says how it behaves.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request as askHttp } from 'node:http';
const read = () => { try { return JSON.parse(readFileSync('/p/program.json', 'utf8')); } catch { return {}; } };
const plan = read();
const args = process.argv.slice(2);
const name = process.argv[1].split('/').slice(2).join('/');
// The background service keeps the version it was started with.
const service = args.includes('--service');
const version = process.env.STUB_VERSION ?? plan.version ?? '2.7.0';
if (args[0] === '--version') { if (plan.mute) process.exit(3); console.log(version); process.exit(0); }
const keys = ['HOME', 'OPENCODE_CONFIG', 'OPENCODE_DISABLE_AUTOUPDATE', 'OPENCODE_FILEWATCHER_DISABLE', 'LANG', 'TZ', 'XDG_DATA_HOME', 'XDG_CONFIG_HOME', 'OPENCODE_BINARY', 'NODE_ENV', 'OPENCODE_PTY_HANDOFF'];
appendFileSync('/p/program.log', `${JSON.stringify({ name, pid: process.pid, args: args.map((arg, at) => (args[at - 1] === '--port' ? '<port>' : arg)),
  env: Object.fromEntries(keys.map((key) => [key, process.env[key] ?? null])), secret: Boolean(process.env.OPENCODE_SERVER_PASSWORD), passwords: [process.env.OPENCODE_PASSWORD ?? null, process.env.OPENCODE_SERVER_PASSWORD ?? null], path: process.env.PATH, content: process.env.OPENCODE_CONFIG_CONTENT,
  secrets: { folder: process.env.OPENCHAMBER_PLUGIN_SECRETS_DIR ?? null, key: process.env.OPENCHAMBER_PLUGIN_KEY_FILE ?? null },
  cwd: process.cwd(), asked: args[args.indexOf('--port') + 1] === process.env.ASKED_PORT,
  all: Object.fromEntries(Object.entries(process.env).filter(([key, value]) => key !== 'PARITY_CLOCK' && !(key === 'LD_PRELOAD' && value === '/parity-clock/clock.so') && !key.startsWith('OPENCHAMBER_') && key !== '_' && key !== 'PWD' && key !== 'SHLVL' && key !== 'OPENCODE_CONFIG' && key !== 'OPENCODE_CONFIG_CONTENT').map(([key, value]) => [key, /PASSWORD|TOKEN/.test(key) ? '<set>' : value]).sort()) })}\n`);
if (args[0] === 'upgrade') process.exit(plan.upgrade ?? 0);
if (plan.exit !== undefined) { console.error('broken program'); process.exit(plan.exit); }
const password = service && !process.env.STUB_PORT ? randomBytes(16).toString('hex') : process.env.OPENCODE_SERVER_PASSWORD;
const wait = `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`;
const readers = new Set();
// What the scene lets happen in the chats, and what the server asked of them.
const happens = () => { let list; try { list = JSON.parse(readFileSync('/p/say.json', 'utf8')); } catch { return; } rmSync('/p/say.json');
  for (const [type, data] of list) for (const reader of readers) reader.write(`data: ${JSON.stringify({ id: `evt_${randomBytes(6).toString('hex')}`, created: Date.now(), type, location: { directory: '/p/project' }, data })}\n\n`); };
setInterval(happens, 100).unref();
let asked = 0;
const server = createServer((request, response) => {
  const path = request.url.split('?')[0];
  const send = (status, body) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(body)); };
  if (request.headers.authorization !== wait) return send(401, { error: 'Unauthorized' });
  if (path === '/api/experimental/migration/v1') return send(200, { status: plan.stop ? 'error' : 'completed' });
  if (path === '/api/info') return read().sick ? send(500, { error: 'sick' }) : send(200, { version, pid: process.pid });
  if (path === '/api/event' && !plan.forward) { response.writeHead(200, { 'content-type': 'text/event-stream' }); response.write(`data: ${JSON.stringify({ id: 'evt_connected', type: 'server.connected', data: {} })}\n\n`); appendFileSync('/p/streams.log', `${Date.now()}\n`); const beat = setInterval(() => { if (!read().hush) response.write(': still here\n\n'); }, 10000); response.on('close', () => clearInterval(beat)); readers.add(response); response.on('close', () => readers.delete(response)); return undefined; }
  if (path === '/api/experimental/generate/image') return undefined;
  const chat = /^\/api\/session\/(ses_\w+)$/.exec(path)?.[1];
  if (chat && read().chatty) return send(200, { data: { id: chat, title: 'Lab', projectID: 'project', location: { directory: '/p/project' }, time: { created: 1700000000000, updated: 1700000000000 }, cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } } } });
  if (path === '/api/session/active' && read().chatty) return send(200, { data: {} });
  if (path === '/api/session' && read().chatty) return send(200, { data: [], cursor: {} });
  if (path.endsWith('/synthetic') && !plan.forward) {
    let text = ''; request.on('data', (part) => { text += part; });
    request.on('end', () => { appendFileSync('/p/asked.log', `${JSON.stringify({ at: Date.now(), path, body: JSON.parse(text) })}\n`); const status = (read().synthetic ?? [])[asked++] ?? 200; send(status, status === 200 ? { data: {} } : { _tag: 'ConflictError' }); });
    return undefined;
  }
  if (path === '/api/experimental/persistent-pty/handoff') {
    appendFileSync('/p/handoff.log', `${request.method}\n`);
    return send(200, { handoff: { directory: '/p/tmp', instanceID: 'one', ticket: 'two', expiresAt: Date.now() + 30000 } });
  }
  if (plan.answers?.[path]) return send(200, plan.answers[path]);
  if (plan.forward) {
    const headers = { ...request.headers };
    delete headers.authorization;
    // A connection kept from the last question may close just as the next one goes out.
    const ask = askHttp({ agent: false, host: '127.0.0.1', port: plan.forward, method: request.method, path: request.url, headers }, (answer) => { response.writeHead(answer.statusCode, answer.headers); answer.pipe(response); });
    ask.on('error', () => response.destroy());
    response.on('close', () => ask.destroy());
    request.pipe(ask);
    return undefined;
  }
  const session = { id: 'ses_one', title: 'Lab', projectID: 'project', location: { directory: '/p/project' }, time: { created: 1700000000000, updated: 1700000000000 }, cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } } };
  if (plan.load && path === '/api/session') return send(200, { data: [session], cursor: {} });
  if (plan.load && path === '/api/session/ses_one') return send(200, { data: session });
  if (plan.load && path === '/api/session/active') return send(200, { data: { ses_one: { type: 'running' } } });
  return send(200, { data: [] });
});
// A program the agent left running, and one that does not hear the request to stop.
if (plan.helper && !args.includes('--stdio')) spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', '/p/helper'], { stdio: 'ignore' });
if (plan.deaf) for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => {});
const at = args.indexOf('--port');
// A scene may speak as an agent with its tools.
if (process.env.OPENCHAMBER_AGENT_TOOL_TOKEN) writeFileSync('/p/agent-token', process.env.OPENCHAMBER_AGENT_TOOL_TOKEN);
// Loads the listed plugins as Core does and answers the calls written to `/p/call.json`.
if (plan.load) {
  const { existsSync } = await import('node:fs');
  const { createHash } = await import('node:crypto');
  const { pathToFileURL } = await import('node:url');
  const sorted = (value) => (Array.isArray(value) ? value.map(sorted) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted(value[key])])) : value);
  const short = (value) => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(sorted(value))).digest('hex').slice(0, 12);
  const docs = [process.env.OPENCODE_CONFIG ? readFileSync(process.env.OPENCODE_CONFIG, 'utf8') : '{}', process.env.OPENCODE_CONFIG_CONTENT ?? '{}'].map((text) => JSON.parse(text));
  const listed = docs.flatMap((doc) => doc.plugins ?? []).filter((entry) => typeof entry === 'string' && entry.startsWith('/'));
  const hooks = [], transforms = [], broken = [];
  let tools = new Map();
  const reload = async () => {
    const next = new Map([['shell', { name: 'shell', description: 'Run', options: {}, input: {} }]]);
    const editor = { add: (tool) => next.set(tool.name, tool), get: (id) => next.get(id), list: () => [...next].map(([id, tool]) => ({ id, ...tool })), remove: (id) => next.delete(id), update: (id, change) => { if (next.has(id)) change(next.get(id)); }, namespace: () => {} };
    for (const run of transforms) await run(editor);
    tools = next;
  };
  // Everything the plugins ask beyond tools and hooks answers nothing.
  const quiet = () => new Proxy(function () {}, { get: (own, key) => (key === 'then' ? undefined : key === Symbol.asyncIterator ? async function* () {} : key === Symbol.iterator ? function* () {} : typeof key === 'symbol' ? own[key] : quiet()), apply: async () => undefined });
  const area = (name) => new Proxy({}, { get: (_, key) => (key === 'then' ? undefined : key === 'hook' ? async (event) => { hooks.push(`${name}.${event}`); } : name === 'tool' && key === 'transform' ? async (run) => { transforms.push(run); await reload(); return { dispose: async () => { transforms.splice(transforms.indexOf(run), 1); await reload(); } }; }
    : name === 'tool' && key === 'reload' ? reload : key === 'transform' ? async () => { hooks.push(`${name}.transform`); } : quiet()) });
  const ctx = new Proxy({}, { get: (_, key) => (key === 'then' ? undefined : area(String(key))) });
  for (const folder of listed) {
    try { await (await import(pathToFileURL(existsSync(`${folder}/index.js`) ? `${folder}/index.js` : folder).href)).default.setup(ctx); } catch (error) { broken.push(`${folder.split('/').pop()}: ${error.message}`); }
  }
  setInterval(async () => {
    const seen = { hooks: [...new Set(hooks)].sort(), broken, tools: Object.fromEntries([...tools].sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, tool]) => [id, { description: short(tool.description), input: short(tool.input), options: tool.options ?? null }])) };
    writeFileSync('/p/loaded.json', JSON.stringify(seen));
    let call; try { call = JSON.parse(readFileSync('/p/call.json', 'utf8')); } catch { return; }
    rmSync('/p/call.json');
    let answer;
    try { answer = await tools.get(call.tool).execute(call.input, { sessionID: 'ses_one', messageID: 'msg_one', id: `call_${call.id}`, agent: 'build', signal: AbortSignal.timeout(call.wait ?? 15000), progress: async () => {}, ...call.context }); } catch (error) { answer = { threw: String(error?.message ?? error) }; }
    for (const name of ['answer', `answer-${call.id}`]) writeFileSync(`/p/${name}.json`, JSON.stringify({ id: call.id, answer }));
  }, 100);
}
// A run on a copy of the database moves the chats of OpenCode 1, all or up to one of them.
if (args.includes('--stdio')) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(process.env.OPENCODE_DB);
  for (const { id } of db.prepare('SELECT id FROM session ORDER BY id').all()) {
    if (id === plan.stop) { db.prepare("UPDATE kv SET value = ? WHERE key = 'migration.v1-v2'").run(JSON.stringify({ phase: 'sessions', cursor: id })); break; }
    db.prepare('INSERT INTO session_v2 SELECT id, title, time_updated FROM session WHERE id = ?').run(id);
    db.prepare('INSERT INTO session_message SELECT id, session_id, data FROM message WHERE session_id = ?').run(id);
    db.prepare('INSERT INTO event_sequence VALUES (?, 1)').run(id);
  }
  if (!plan.stop) db.exec("UPDATE kv SET value = '{\"phase\":\"completed\"}' WHERE key = 'migration.v1-v2'");
  if (plan.ahead) db.exec("INSERT INTO migration VALUES ('newer')");
  db.close();
  process.stdin.on('end', () => process.exit(0)).resume();
}
const host = service ? '127.0.0.1' : args[args.indexOf('--hostname') + 1];
// A computer where OpenCode takes its time to start.
setTimeout(() => server.listen(service ? Number(process.env.STUB_PORT || 0) : Number(args[at + 1]), host, () => {
  if (service) {
    const dir = `${process.env.XDG_STATE_HOME}/opencode`;
    mkdirSync(dir, { recursive: true });
    writeFileSync(`${dir}/service.json`, JSON.stringify({ id: randomBytes(8).toString('hex'), version, url: `http://${host}:${server.address().port}`, pid: process.pid, password }));
  }
  if (args.includes('--stdio')) console.log(JSON.stringify({ url: `http://${host}:${server.address().port}` }));
  else if (!plan.silent) console.log(`opencode server listening on http://${host}:${server.address().port}`); }), plan.late ?? 0);
