import { createServer, request } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, copyFileSync, createWriteStream } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const harness = dirname(fileURLToPath(import.meta.url));
const repo = process.env.BENCH_REPO ?? resolve(harness, '../../../../..');
const root = resolve(process.env.BENCH_ROOT);
const opencode = process.env.BENCH_OPENCODE_BIN ?? 'opencode';
const { startIsolatedServer } = await import(pathToFileURL(join(repo, 'scripts/perf/isolated-server.mjs')));
const recording = join(root, 'recording');
const read = (file) => JSON.parse(readFileSync(join(recording, file), 'utf8'));
const { project, home, config } = read('upstream.json');
const { session } = read('session.json');
const frames = read('stream-wire.json');
const history = read('history-wire.json').reverse();
const fullNativePage = JSON.stringify({ data: history, cursor: {} });
const promptID = frames.find(({ wire }) => wire.type === 'session.inbox.enqueued').wire.data.inboxID;
const baselineHome = join(root, 'baseline-home');
const baselineDb = join(baselineHome, '.local/share/opencode/opencode.db');
mkdirSync(dirname(baselineDb), { recursive: true });
copyFileSync(join(recording, 'baseline.db'), baselineDb);
if (!baselineHome.startsWith(`${root}/`)) throw new Error('Invalid baseline home');
const password = randomUUID();
const authorization = `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`;
const env = { OPENCODE_SERVER_PASSWORD: password, USER: process.env.USER, PATH: process.env.PATH, TMPDIR: root, LANG: 'en_US.UTF-8', OPENCODE_CONFIG_CONTENT: JSON.stringify(config) };
const ports = { baseline: 54983, final: 54984, proxy: 54985, oc: 54986 };
const upstream = [];
const listeners = new Set();
let stand;
let task;
let completed = false;
let result = null;
const cleanup = async () => {
  clearTimeout(task);
  for (const child of upstream) if (child.exitCode === null) child.kill('SIGTERM');
  await stand?.stop();
};
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => { void cleanup().finally(() => process.exit(0)); });
process.on('exit', () => { for (const child of upstream) if (child.exitCode === null) child.kill('SIGTERM'); });
for (const [phase, h] of [['baseline', baselineHome], ['final', home]]) {
  const child = spawn(opencode, ['serve', '--hostname', '127.0.0.1', '--port', String(ports[phase])], {
    cwd: project, env: { ...env, HOME: h, XDG_DATA_HOME: join(h, '.local/share'), XDG_CONFIG_HOME: join(h, '.config'), XDG_STATE_HOME: join(h, '.local/state'), XDG_CACHE_HOME: join(h, '.cache') }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  upstream.push(child);
  const log = createWriteStream(join(root, `${phase}.log`), { flags: 'a' });
  child.stdout.pipe(log); child.stderr.pipe(log);
  let ready = false;
  for (let i = 0; i < 100 && child.exitCode === null; i++) {
    ready = await fetch(`http://127.0.0.1:${ports[phase]}/api/session/${session.id}`, { headers: { authorization, 'x-opencode-directory': encodeURIComponent(project) } }).then((r) => r.ok, () => false);
    if (ready) break;
    await delay(100);
  }
  if (!ready) throw new Error(`${phase} upstream did not return recorded session`);
}
const response = await fetch(`http://127.0.0.1:${ports.final}/api/session/${session.id}/message/${promptID}`, { headers: { authorization, 'x-opencode-directory': encodeURIComponent(project) } });
if (!response.ok) throw new Error(`recorded prompt read failed: ${response.status}`);
const { data: prompt } = await response.json();
if (prompt?.id !== promptID || prompt.type !== 'user') throw new Error('recorded prompt did not materialize');
const nativePageDuringStream = JSON.stringify({ data: [prompt, ...history.slice(0, 79)], cursor: {} });
let startedAt = null;
const control = (name, res) => {
  const reply = (data, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
  if (name === 'reset') {
    if (task) return reply({ error: 'replay active' }, 409);
    completed = false;
    result = null;
    startedAt = null;
    return reply({ listeners: listeners.size });
  }
  if (name === 'play' || name === 'native-prompt') {
    if (completed || task || listeners.size === 0) return reply({ error: 'replay not ready', completed, listeners: listeners.size }, 409);
    const start = performance.now();
    startedAt = Date.now();
    let index = 0;
    let maxDelay = 0;
    let minimumListeners = listeners.size;
    const advance = () => {
      const elapsed = performance.now() - start;
      while (index < frames.length && frames[index].t <= elapsed) {
        const { t, wire } = frames[index++];
        maxDelay = Math.max(maxDelay, elapsed - t);
        minimumListeners = Math.min(minimumListeners, listeners.size);
        if (index === frames.length) completed = true;
        const chunk = `data: ${JSON.stringify(wire)}\n\n`;
        for (const listener of listeners) listener.write(chunk);
      }
      if (index < frames.length) task = setTimeout(advance, Math.max(1, frames[index].t - (performance.now() - start)));
      else {
        task = null;
        result = { frames: index, elapsed, maxDelay, minimumListeners, startedAt, endedAt: Date.now() };
      }
    };
    task = setTimeout(advance, frames[0].t);
    return name === 'native-prompt' ? res.writeHead(204).end() : reply({ startedAt, listeners: listeners.size });
  }
  return reply({ result, startedAt, listeners: listeners.size });
};
const proxy = createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const pathname = url.pathname;
  if (!completed && req.method === 'GET' && pathname === `/api/session/${session.id}/message` && url.searchParams.get('limit') === '80' && url.searchParams.get('order') === 'desc') {
    console.log(JSON.stringify({ nativeHistoryRows: JSON.parse(fullNativePage).data.length, path: req.url }));
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(task ? nativePageDuringStream : fullNativePage);
    return;
  }
  if (pathname.startsWith('/__bench/')) return control(pathname.slice(9), res);
  if (req.method === 'POST' && pathname === `/api/session/${session.id}/prompt`) {
    req.resume();
    return control('native-prompt', res);
  }
  const event = pathname === '/api/event';
  const port = completed && !event ? ports.final : ports.baseline;
  const forward = request({ hostname: '127.0.0.1', port, method: req.method, path: req.url, headers: { ...req.headers, host: `127.0.0.1:${port}`, authorization } }, (response) => {
    res.writeHead(response.statusCode, response.headers);
    if (event && response.statusCode === 200) {
      listeners.add(res);
      res.once('close', () => { listeners.delete(res); response.destroy(); });
    }
    response.pipe(res);
  });
  res.once('close', () => forward.destroy());
  forward.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
  req.pipe(forward);
});
await new Promise((ok, fail) => { proxy.once('error', fail); proxy.listen(ports.proxy, '127.0.0.1', ok); });
try {
  stand = await startIsolatedServer({ repo, dist: join(repo, 'packages/web/dist'), state: join(root, 'server-state'), project, port: ports.oc, fixturePort: 54981, logFile: join(root, 'server.log'), env: { OPENCODE_HOST: `http://127.0.0.1:${ports.proxy}`, OPENCHAMBER_RELAY_HOST: 'off', OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR: '' } });
  const version = await fetch(`${stand.url}/api/session/${session.id}`);
  if (!version.ok) throw new Error(`OpenChamber session probe returned ${version.status}: ${await version.text()}`);
  console.log(JSON.stringify({ url: stand.url, serverPid: stand.pid, upstreamPids: upstream.map((child) => child.pid), session: session.id, project, bundle: stand.bundle, frames: frames.length }));
} catch (error) {
  await cleanup();
  proxy.closeAllConnections();
  proxy.close();
  throw error;
}
