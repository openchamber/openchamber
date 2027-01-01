#!/usr/bin/env node
// Stands in for the OpenCode program when the process itself is under test. `/p/program.json` says how it behaves.
import { randomBytes } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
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
  env: Object.fromEntries(keys.map((key) => [key, process.env[key] ?? null])), secret: Boolean(process.env.OPENCODE_SERVER_PASSWORD), path: process.env.PATH, content: process.env.OPENCODE_CONFIG_CONTENT,
  cwd: process.cwd(), asked: args[args.indexOf('--port') + 1] === process.env.ASKED_PORT,
  all: Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('OPENCHAMBER_') && key !== '_' && key !== 'PWD' && key !== 'SHLVL' && key !== 'OPENCODE_CONFIG' && key !== 'OPENCODE_CONFIG_CONTENT').map(([key, value]) => [key, /PASSWORD|TOKEN/.test(key) ? '<set>' : value]).sort()) })}\n`);
if (args[0] === 'upgrade') process.exit(plan.upgrade ?? 0);
if (plan.exit !== undefined) { console.error('broken program'); process.exit(plan.exit); }
const password = service && !process.env.STUB_PORT ? randomBytes(16).toString('hex') : process.env.OPENCODE_SERVER_PASSWORD;
const wait = `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`;
const server = createServer((request, response) => {
  const path = request.url.split('?')[0];
  const send = (status, body) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(body)); };
  if (request.headers.authorization !== wait) return send(401, { error: 'Unauthorized' });
  if (path === '/api/experimental/migration/v1') return send(200, { status: plan.stop ? 'error' : 'completed' });
  if (path === '/api/info') return read().sick ? send(500, { error: 'sick' }) : send(200, { version, pid: process.pid });
  if (path === '/api/event') { response.writeHead(200, { 'content-type': 'text/event-stream' }); response.write(':ok\n\n'); return undefined; }
  if (path === '/api/experimental/persistent-pty/handoff') {
    appendFileSync('/p/handoff.log', `${request.method}\n`);
    return send(200, { handoff: { directory: '/p/tmp', instanceID: 'one', ticket: 'two', expiresAt: Date.now() + 30000 } });
  }
  if (plan.answers?.[path]) return send(200, plan.answers[path]);
  return send(200, { data: [] });
});
const at = args.indexOf('--port');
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
server.listen(service ? Number(process.env.STUB_PORT || 0) : Number(args[at + 1]), host, () => {
  if (service) {
    const dir = `${process.env.XDG_STATE_HOME}/opencode`;
    mkdirSync(dir, { recursive: true });
    writeFileSync(`${dir}/service.json`, JSON.stringify({ id: randomBytes(8).toString('hex'), version, url: `http://${host}:${server.address().port}`, pid: process.pid, password }));
  }
  if (args.includes('--stdio')) console.log(JSON.stringify({ url: `http://${host}:${server.address().port}` }));
  else if (!plan.silent) console.log(`opencode server listening on http://${host}:${server.address().port}`); });
