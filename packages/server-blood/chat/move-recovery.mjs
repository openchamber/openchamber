import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

async function forward(core, barrier, profile) {
  const { createServer, request } = await import('node:http');
  const { once } = await import('node:events');
  const { existsSync, readdirSync, readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const lease = request(barrier + '/lease');
  lease.on('error', () => process.exit(1));
  lease.on('close', () => process.exit(0));
  lease.end();
  let upstream;
  const proxy = createServer((req, res) => {
    const moving = req.method === 'POST' && /^\/api\/session\/ses_\w+\/move$/.test(req.url);
    let evidence;
    if (moving) {
      const suffix = `.move-${req.url.split('/')[3]}.agent`;
      const path = readdirSync(profile).find(name => name.endsWith(suffix));
      if (path && existsSync(join(profile, path))) evidence = JSON.parse(readFileSync(join(profile, path), 'utf8'));
    }
    const call = request(upstream + req.url, { method: req.method, headers: req.headers }, async reply => {
      if (moving) {
        reply.resume();
        await once(reply, 'end');
        const row = await fetch(upstream + req.url.slice(0, -5), {
          headers: { authorization: req.headers.authorization },
        }).then(r => r.json());
        await fetch(barrier, { method: 'POST', body: JSON.stringify({
          status: reply.statusCode, id: row.data?.id, directory: row.data?.location?.directory, evidence,
        }) });
        return;
      }
      res.writeHead(reply.statusCode, reply.headers);
      reply.pipe(res);
    });
    call.on('error', () => res.destroy());
    res.on('close', () => call.destroy());
    req.pipe(call);
  });
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  proxy.unref();
  const log = console.log;
  console.log = (line, ...rest) => {
    const url = String(line).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    if (!url || !(line.startsWith('server listening on ') || line.startsWith('{"url":'))) return log(line, ...rest);
    console.log = log;
    upstream = url;
    log(line.replace(url, `http://127.0.0.1:${proxy.address().port}`));
  };
  await import(core);
}

const win = process.platform === 'win32';
const read = file => readFileSync(file, 'utf8');
const sha = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const mkdir = path => mkdirSync(path, { recursive: true, mode: 0o700 });
const normalized = path => resolve(path).replaceAll('\\', '/');

async function exercise(direct, mode, base) {
  const carry = mode !== 'plain';
  const conflict = mode.endsWith('-edit');
  const home = join(base, 'home');
  const root = normalized(join(home, 'project'));
  const profile = join(home, '.config', 'openchamber');
  const lib = join(direct, 'libexec');
  const server = join(lib, win ? 'server.exe' : 'server');
  const core = join(lib, 'opencode-server', 'serve.mjs');
  const entry = win ? join(base, 'opencode-server') : resolve('opencode-server');
  const token = randomUUID();
  const barrier = `/${randomUUID()}`;
  const interrupted = Promise.withResolvers();
  const created = Promise.withResolvers();
  const before = `Before ${randomUUID()}`, after = `After ${randomUUID()}`;
  const prompt = `Move ${randomUUID()}`;
  const setup = `Create reader ${randomUUID()}`;
  const draft = 'carry my draft\n';
  let owner, child, ended, url, requests = 0, switches = 0, context = false, installedEntry = false;
  console.log(mode, 'server', sha(server), 'Core', sha(core));

  const fixture = createServer(async (req, res) => {
    if (req.url === barrier + '/lease') return;
    let raw = '';
    for await (const chunk of req) raw += chunk;
    if (req.url === barrier) {
      switches++;
      interrupted.resolve(JSON.parse(raw));
      res.writeHead(204).end();
      return;
    }
    if (req.url !== '/v1/chat/completions') return res.writeHead(404).end();
    const { messages, tools } = JSON.parse(raw);
    const last = JSON.stringify(messages.at(-1));
    const control = tools?.some(t => t.function.name === 'openchamber') && messages.at(-1).role === 'user';
    const move = last.includes(prompt) && control;
    const create = last.includes(setup) && control;
    let delta = { role: 'assistant', content: last.includes(after) ? 'Continued' : 'Original' };
    if (move || create) {
      if (move) requests++;
      const action = move ? 'session.moveToWorktree' : 'session.create';
      const parameters = move ? { sessionId: owner, worktree: 'reader', branch: 'feature/reader',
        carry: carry ? ['draft.txt'] : undefined } :
        { prompt: before, ownWork: true, model: 'fixture/local', agent: 'build', title: 'Reader' };
      delta = { role: 'assistant', tool_calls: [{ index: 0, id: `call_${randomUUID()}`, type: 'function',
        function: { name: 'openchamber', arguments: JSON.stringify({ action, parameters }) } }] };
    } else if (messages.at(-1).role === 'tool') {
      const reply = JSON.parse(messages.at(-1).content);
      if (!owner) {
        if (reply.action === 'session.create' && reply.ok) created.resolve(reply.data.sessionId);
        else created.resolve(null);
      } else interrupted.resolve({ error: `Tool returned before interruption: ${last.slice(0, 300)}` });
    }
    if (last.includes(after) && messages.some(m => m.role === 'user' && JSON.stringify(m).includes(before)) &&
        messages.some(m => m.role === 'assistant' && JSON.stringify(m).includes('Original'))) context = true;
    const choices = [{ index: 0, delta, finish_reason: move ? 'tool_calls' : 'stop' }];
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`data: ${JSON.stringify({ id: 'chatcmpl-move', model: 'local', choices })}\n\ndata: [DONE]\n\n`);
  });
  fixture.listen(0, '127.0.0.1');
  await once(fixture, 'listening');
  const local = `http://127.0.0.1:${fixture.address().port}`;
  const env = {
    HOME: home, USERPROFILE: home, SystemRoot: process.env.SystemRoot,
    ...(!win && { LD_LIBRARY_PATH: join(direct, 'lib') }),
    PATH: win ? join(process.env.SystemRoot, 'System32') : '/usr/bin:/bin',
    TEMP: join(home, 'tmp'), TMP: join(home, 'tmp'), TMPDIR: join(home, 'tmp'),
    LOCALAPPDATA: join(home, 'Local'), APPDATA: join(home, 'Roaming'),
    OPENCHAMBER_LOCAL_DIRECTORY: root, OPENCHAMBER_DATA_DIR: profile, OPENCHAMBER_LOCAL_PERSISTENT: '1',
    OPENCHAMBER_LOCAL_DIST: join(direct, 'dist'), OPENCHAMBER_LOCAL_UI_PASSWORD: randomUUID(),
    OPENCHAMBER_LOCAL_CLI_UI: '1',
    OPENCHAMBER_LOCAL_TOKEN: token, OPENCHAMBER_LOCAL_GIT_WRITES: '1',
    OPENCHAMBER_LOCAL_OPENCODE_BINARY: join(entry, win ? 'launch.exe' : 'serve.mjs'),
    OPENCHAMBER_RELAY_URL: local.replace('http:', 'ws:') + '/ws',
    HTTPS_PROXY: 'http://127.0.0.1:1', NO_PROXY: '127.0.0.1',
  };
  const git = (cwd, ...args) => execFileSync(win ? 'git.exe' : 'git', args, { cwd, env: {
    ...env, PATH: win ? process.env.PATH : env.PATH, GIT_CONFIG_NOSYSTEM: '1',
  }, encoding: 'utf8' }).trim();
  async function api(path, body, status) {
    const res = await fetch(url + path, { method: body ? 'POST' : 'GET', body: JSON.stringify(body),
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(30000) });
    const raw = await res.text();
    assert.ok(status ? res.status === status : res.ok, `${path} ${res.status} ${raw.slice(0, 140)}`);
    const data = raw && JSON.parse(raw);
    return data?.data ?? data;
  }
  async function start() {
    child = spawn(win ? join(base, 'server.exe') : server, ['--port', '0'],
      { env, cwd: root, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    ended = once(child, 'exit');
    let errors = '';
    const ready = Promise.withResolvers();
    child.stderr.on('data', chunk => {
      errors += chunk;
      const match = errors.match(/Listening on (http:\/\/127\.0\.0\.1:\d+)/);
      if (match) ready.resolve(match[1]);
    });
    ended.then(([code]) => ready.reject(Error(`startup ${code}: ${errors.replaceAll(token, '[removed]')}`)), ready.reject);
    const timer = setTimeout(() => ready.reject(Error('startup timeout')), 45000);
    try { url = await ready.promise; } finally { clearTimeout(timer); }
    assert.equal((await api('/health')).isOpenCodeReady, true);
  }
  async function stop(signal) {
    if (child?.exitCode === null && child.signalCode === null) {
      assert.ok(child.kill(signal));
      await ended;
    }
  }
  try {
    for (const dir of [root, profile, entry, env.TEMP, env.APPDATA, join(env.LOCALAPPDATA, 'Temp')]) mkdir(dir);
    if (win) {
      linkSync(server, join(base, 'server.exe'));
      for (const file of ['node.exe', 'launch.exe']) linkSync(join(lib, 'opencode-server', file), join(entry, file));
    }
    const mounted = join(entry, 'core');
    if (win) {
      mkdir(mounted);
      for (const file of readdirSync(join(lib, 'opencode-server'), { recursive: true, withFileTypes: true })) {
        const path = join(file.parentPath, file.name);
        const dest = join(mounted, relative(join(lib, 'opencode-server'), path));
        if (file.isDirectory()) mkdir(dest);
        else if (file.isFile()) linkSync(path, dest);
      }
    }
    const installed = join(mounted, 'serve.mjs');
    assert.equal(sha(installed), sha(core));
    writeFileSync(join(entry, 'serve.mjs'), `${forward.toString()}
await forward(${JSON.stringify(pathToFileURL(installed).href)}, ${JSON.stringify(local + barrier)}, ${JSON.stringify(profile)});\n`, { flag: 'wx' });
    installedEntry = true;
    const project = { path: root, id: 'path_' + Buffer.from(root).toString('base64url'), label: 'Project', addedAt: Date.now() };
    writeFileSync(join(profile, 'settings.json'), JSON.stringify({ agentControlToolEnabled: true,
      projects: [project], activeProjectId: project.id, lastDirectory: root }));
    writeFileSync(join(root, 'opencode.json'), JSON.stringify({ model: 'fixture/local', providers: {
      fixture: { name: 'Fixture', package: 'aisdk:@ai-sdk/openai-compatible',
        settings: { baseURL: local + '/v1', apiKey: 'fixture' }, models: { local: { modelID: 'local', name: 'Local' } } },
    } }));
    for (const dir of [join(home, '.config', 'opencode'), join(profile, 'opencode/config/opencode'), join(env.APPDATA, 'opencode')]) {
      mkdir(dir);
      writeFileSync(join(dir, 'opencode.json'), read(join(root, 'opencode.json')));
    }
    git(root, 'init', '-q', '-b', 'main');
    git(root, 'add', 'opencode.json');
    git(root, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'Initial');
    const head = git(root, 'rev-parse', 'HEAD');
    const sourceFile = join(root, 'draft.txt');
    writeFileSync(sourceFile, draft);
    await start();
    const create = async title => (await api('/api/session', { title, location: { directory: root },
      agent: 'build', model: { id: 'local', providerID: 'fixture' } })).id;
    const parent = await create('Parent');
    const foreign = await create('Unrelated');
    await api(`/api/session/${parent}/prompt`, { text: setup });
    const setupTimeout = setTimeout(() => created.resolve(null), 60000);
    owner = await created.promise.finally(() => clearTimeout(setupTimeout));
    assert.ok(owner, 'Agent did not create an ownWork child');
    console.log('created', { parent, owner, foreign });
    const chat = `/api/session/${owner}`;
    const history = () => api(chat + '/message?order=asc&limit=100');
    async function turn(text, answer) {
      if (text !== before) await api(chat + '/prompt', { text });
      for (let n = 0; n < 200; n++) {
        const rows = await history();
        const active = await api('/api/session/active');
        if (rows.some(m => m.type === 'user' && m.text === text) && rows.at(-1)?.type === 'idle' &&
            !(owner in active) && !(parent in active)) {
          assert.equal(rows.at(-1).outcome, 'succeeded');
          assert.ok(rows.some(m => m.type === 'assistant' && JSON.stringify(m.content).includes(answer)));
          return rows;
        }
        await delay(150);
      }
      throw Error('Turn timeout');
    }
    let rows = await turn(before, 'Original');
    console.log('initial history', rows.map(r => r.type));
    await api(`/api/session/${parent}/prompt`, { text: prompt });
    const timer = setTimeout(() => interrupted.reject(Error('Core MOVE timeout')), 90000);
    const switched = await interrupted.promise.finally(() => clearTimeout(timer));
    assert.ok(!switched.error, switched.error);
    assert.ok([200, 204].includes(switched.status));
    assert.equal(switched.id, owner);
    const dest = normalized(switched.directory);
    const rel = relative(base, dest);
    assert.ok(rel && !isAbsolute(rel) && !rel.startsWith('..') && dest.endsWith('/reader'), dest);
    await stop('SIGKILL');
    const journal = join(profile, readdirSync(profile).find(f => f.endsWith(`.move-${owner}`)));
    const initial = JSON.parse(read(journal));
    assert.equal(initial.phase, 'relocate');
    assert.equal(initial.directory, dest);
    const targetFile = join(dest, 'draft.txt');
    const files = () => [sourceFile, targetFile].map(file => existsSync(file) ? read(file) : null);
    assert.deepEqual(files(), [draft, carry ? draft : null]);
    console.log('interrupted', switched.status, owner, dest, initial.phase, files(), 'evidence', !!switched.evidence);
    const ticket = `${journal}.agent`;
    if (switched.evidence) {
      const evidence = switched.evidence;
      assert.equal(evidence.version, 1);
      assert.equal(evidence.session, owner);
      assert.equal(evidence.caller, parent);
      assert.equal(evidence.parent, parent);
      assert.equal(evidence.claim, initial.claim);
      assert.equal(evidence.digest, sha(journal));
      assert.deepEqual(JSON.parse(read(ticket)), evidence);
    }
    if (conflict) writeFileSync(mode === 'source-edit' ? sourceFile : targetFile, 'intervening edit\n');
    const expected = conflict ? files() : [carry ? null : draft, carry ? draft : null];
    let committed;
    for (let restart = 1; restart <= 2; restart++) {
      await start();
      const session = await api(chat);
      assert.equal(session.id, owner);
      assert.equal(normalized(session.location.directory), dest);
      const record = JSON.parse(read(journal));
      const readSession = async id => {
        const reply = await fetch(url + `/api/session/${id}`, {
          headers: { authorization: `Bearer ${token}`, 'x-opencode-directory': encodeURIComponent(dest) },
          signal: AbortSignal.timeout(30000),
        });
        const payload = await reply.json();
        return { status: reply.status, id: payload.data?.id };
      };
      const current = await readSession(owner);
      const unrelated = await readSession(foreign);
      console.log('restart', restart, record.phase, files(), 'reader', current.status, unrelated.status, 'receipt', record.receipt);
      assert.equal(record.phase, conflict ? 'relocate' : 'done');
      assert.ok(switched.evidence, 'Missing durable evidence before Core MOVE');
      assert.equal(existsSync(ticket), conflict);
      assert.deepEqual(files(), expected);
      assert.equal(record.claim, initial.claim);
      assert.equal(git(dest, 'rev-parse', 'HEAD'), head);
      assert.equal(git(dest, 'branch', '--show-current'), 'feature/reader');
      if (restart === 1) committed = read(journal);
      else assert.equal(read(journal), committed);
      assert.equal(unrelated.status, 403);
      if (conflict) {
        assert.ok(!record.receipt?.sessionId);
        assert.equal(current.status, 403);
      } else {
        const receipt = record.receipt;
        assert.equal(receipt.sessionId, owner);
        assert.equal(receipt.directory, dest);
        assert.equal(receipt.previousDirectory, root);
        assert.equal(receipt.changesMoved, carry);
        assert.deepEqual(receipt.carried, carry ? ['draft.txt'] : []);
        assert.equal(receipt.worktree.path, dest);
        assert.equal(receipt.worktree.branch, 'feature/reader');
        assert.deepEqual(current, { status: 200, id: owner });
        const recovered = await history();
        if (restart === 1) {
          assert.equal(recovered.length, rows.length + 1);
          assert.deepEqual(recovered.slice(0, rows.length), rows);
          const change = recovered.at(-1);
          assert.equal(change.type, 'location-switched');
          assert.equal(change.previous.location.directory, root);
          assert.equal(change.location.directory, dest);
          const next = await turn(after, 'Continued');
          assert.deepEqual(next.slice(0, recovered.length), recovered);
          assert.ok(!next.slice(recovered.length).some(row => row.type === 'location-switched'));
          assert.ok(context);
          rows = next;
        } else {
          assert.deepEqual(recovered, rows);
        }
      }
      assert.equal(requests, 1);
      assert.equal(switches, 1);
      await stop();
    }
    console.log('PASS', mode, owner);
  } finally {
    await stop('SIGKILL');
    fixture.closeAllConnections();
    fixture.close();
    if (installedEntry) rmSync(join(entry, 'serve.mjs'));
  }
}

if (import.meta.main) {
  if (!win) process.umask(0o077);
  const cases = ['plain', 'carry', 'source-edit', 'target-edit'];
  const direct = resolve(process.argv[2]);
  for (const mode of process.argv[3] ? [process.argv[3]] : cases) {
    assert.ok(cases.includes(mode));
    const base = mkdtempSync(join(process.cwd(), 'oc-move-'));
    try { await exercise(direct, mode, base); }
    finally { rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
  }
}
