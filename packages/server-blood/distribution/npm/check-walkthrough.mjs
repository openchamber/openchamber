import assert from 'node:assert/strict';
import { execFileSync, fork } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const modules = ['digest', 'generated', 'hunks', 'index', 'model-settings', 'prompt', 'pull-request', 'routes', 'schema', 'sources', 'store'];

function describe(value) {
  if (value instanceof Error) return { error: value.constructor.name, name: value.name, message: value.message, ...value };
  if (value instanceof Map) return { map: [...value].map(([key, item]) => [key, describe(item)]) };
  if (Array.isArray(value)) return value.map(describe);
  if (value === undefined) return { undefined: true };
  if (value === Object(value) && !(value instanceof Function)) {
    return { frozen: Object.isFrozen(value), fields: Object.entries(value).map(([key, item]) => [key, describe(item)]) };
  }
  return Object(value) instanceof Number && !Number.isFinite(value) ? { number: String(value) } : value;
}

function sorted(value) {
  if (Array.isArray(value)) return value.map(sorted);
  return value === Object(value) ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])])) : value;
}

function random(seed) {
  let state = seed;
  const next = limit => {
    state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0;
    return ((state ^ (state >>> 13)) >>> 0) % limit;
  };
  return { next, pick: list => list[next(list.length)] };
}

function repository(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@localhost',
    GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@localhost', GIT_AUTHOR_DATE: '2026-01-02T03:04:05Z', GIT_COMMITTER_DATE: '2026-01-02T03:04:05Z' };
  const git = (...args) => execFileSync('git', args, { cwd: dir, env, encoding: 'utf8' }).trim();
  const write = (name, text) => {
    const file = Buffer.isBuffer(name) ? Buffer.concat([Buffer.from(`${dir}/`), name]) : path.join(dir, name);
    if (!Buffer.isBuffer(name)) fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  const lines = (count, mark = '') => Array.from({ length: count }, (_, index) => `line ${index}${mark}`).join('\n') + '\n';
  git('init', '-q', '-b', 'main');
  write('src/app.ts', lines(60));
  write('move me.txt', lines(30));
  write('gone.txt', 'bye\n');
  write('crlf.txt', 'one\r\ntwo\r\nthree\r\n');
  write('bun.lock', 'a\n');
  write('файл "q".txt', 'x\n');
  write('back\\slash.txt', 'x\n');
  write('data.bin', Buffer.from([0, 1, 2, 3]));
  write(Buffer.from([0x62, 0xff, 0x2e, 0x74]), 'even\n');
  git('add', '-A');
  git('commit', '-qm', 'base');
  git('checkout', '-qb', 'topic');
  write('src/app.ts', lines(60).replace('line 5\n', 'line five\n').replace('line 50\n', 'line fifty\n@@ not a hunk\n'));
  write('src/new.ts', 'export const added = 1;\n');
  git('add', '-A');
  git('commit', '-qm', 'topic');
  const hash = git('rev-parse', 'HEAD');
  git('mv', 'move me.txt', 'moved here.txt');
  git('rm', '-q', 'gone.txt');
  write('src/app.ts', lines(60, '!').replace('line 5!\n', 'staged\n'));
  git('add', 'src/app.ts');
  write('src/app.ts', lines(60, '!').replace('line 5!\n', 'staged\n').replace('line 40!\n', 'unstaged 😀\n'));
  write('crlf.txt', 'one\r\n2\r\nthree\r\n');
  write('bun.lock', 'bb\n');
  write('файл "q".txt', 'why\n');
  write('back\\slash.txt', 'why\n');
  write('data.bin', Buffer.from([0, 9, 9]));
  write('untracked/note.md', '# note\n');
  write(Buffer.from([0x62, 0xff, 0x2e, 0x74]), 'odd\n');
  return { git, write, hash, diff: git('diff', 'HEAD') };
}

const answer = (hunks, extra = {}) => ({
  title: ' Drafts ', story: 'You can [save](#h1,h2) and [send](#h3).\n\n[[diagram]]', focus: 'Drafts survive',
  diagram: [{ from: 'Save', to: 'Send', when: '' }],
  chapters: [{ title: 'A very long chapter title 😀😀', icon: 'path', blurb: 'b', stops: [
    { title: '', hunks, importance: 'critical', prose: ' p ', observations: [{ kind: 'cost', note: 'n' }, { kind: 'x', note: 'n' }, { kind: 'decision', note: ' ' }] }] }],
  routine: [{ path: 'src/app.ts', note: 'n' }, { path: 'missing', note: 'n' }, { path: 'src/app.ts', note: 'again' }], ...extra,
});

async function model() {
  const state = { requests: [], reply: (_, send) => send(500, { message: 'unexpected' }) };
  const flash = { providerID: 'local', id: 'flash', time: { released: 12 }, limit: { context: 200000, output: 32000 }, variants: [{ id: 'fast' }] };
  const catalog = [flash, { ...flash, id: 'tiny', limit: { context: 5000, output: 1000 } }];
  const http = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    res.setHeader('content-type', 'application/json');
    if (state.paused) {
      res.statusCode = 403;
      return res.end(JSON.stringify(state.paused));
    }
    if (req.method !== 'POST') {
      return res.end(JSON.stringify({ data: req.url.includes('/plugin') ? [{}] : req.url.includes('/provider') ? [{ id: 'local' }] : catalog }));
    }
    const body = JSON.parse(raw);
    state.requests.push(body);
    await state.reply(body, (status, value) => {
      res.statusCode = status;
      res.end(JSON.stringify(value));
    });
  });
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  return Object.assign(state, { http, catalog, url: `http://127.0.0.1:${http.address().port}/` });
}

async function exercise(root, home) {
  const load = name => import(pathToFileURL(path.resolve(root, `lib/${name}.js`)));
  const log = [];
  const logged = [];
  console.error = (...args) => logged.push(args.map(item => item instanceof Error ? item.message : String(item)));
  const note = (label, value) => log.push([label, describe(value)]);
  const attempt = async (label, run) => {
    try {
      const value = await run();
      note(label, value);
      return value;
    } catch (error) {
      note(label, error);
      return error;
    }
  };
  const loaded = Object.fromEntries(await Promise.all(modules.map(async name => [name, await load(`walkthrough/${name}`)])));
  const { digest, generated, hunks, index: api, prompt, schema, sources, store } = loaded;
  const settings = loaded['model-settings'];
  const pulls = loaded['pull-request'];
  for (const name of modules) {
    note(`exports ${name}`, Object.keys(loaded[name]).sort().map(key => [key, loaded[name][key] instanceof Function]));
  }
  const { ...constants } = schema;
  note('schema constants', Object.entries(constants).filter(([, value]) => !(value instanceof Function)).sort(([a], [b]) => a < b ? -1 : 1));
  note('instruction', prompt.JSON_RESPONSE_INSTRUCTION);

  const dir = path.join(home, 'repo');
  const { write, git, hash, diff } = repository(dir);
  const patches = [diff, '', '  \n', undefined, null, 5, 'noise\n@@ -1 +1 @@\n', diff.replaceAll('\n', '\r\n'),
    'diff --git a/x b/x\nindex 1..2\n--- a/x\n+++ b/x\n@@ -1,2 +3 @@ f\n-a\n+b\n c\n@@ -1,2 +3 @@ f\n-a\n+b\n c\n@@ bad\n@@ -9 +9,0 @@\r\r\n-z',
    'diff --git "a/\\321\\204.txt" "b/\\321\\204.txt"\n@@ -1 +1 @@\n-a\n+b\n', 'diff --git "a/\\377.t" "b/\\377.t"\nnew file mode 100644\n@@ -0,0 +1 @@\n+a',
    'diff --git a/a b/b\nsimilarity index 90%\ncopy from a\ncopy to b\n', 'diff --git nonsense\n@@ -1 +1 @@\n-a\n',
    'diff --git a/p.png b/p.png\nGIT binary patch\nliteral 1\n'];
  for (const [at, patch] of patches.entries()) {
    await attempt(`parse ${at}`, () => {
      const parsed = hunks.parseDiffFiles(patch, at % 2 ? undefined : 'staged');
      note(`index ${at}`, hunks.indexHunks(parsed.files));
      note(`ids ${at}`, hunks.listHunkIds(parsed.files));
      return parsed;
    });
  }
  for (const name of ['', 'a/bun.lock', 'bun.lock/x', 'x.min.JS', 'a.css.map', 'q.generated.ts', '.generated.', 'gen.gen.x', 'x/Generated/y', 'a.pb.go',
    'a_pb2.py', 'a_pb2_grpc.py', 'a.PB.H', '__snapshots__/a', '__Snapshots__/a', 'x.snap', 'x.SNAP', 'notgenerated/x', 'go.sum', 'x.gen.', 'a/b/']) {
    note(`generated ${name}`, generated.isGeneratedArtifact(name));
  }
  const built = digest.buildDigest([{ scope: 'staged', patch: diff }, { scope: 'pr:3', patch: patches[8] }, { scope: 'branch', patch: '' }]);
  note('digest', built);

  const dice = random(20261231);
  const words = ['h1', 'h2', ' h3 ', 'h4', 'h99', '', 'critical', 'context', 'decision', 'cost', 'path', 'gear', 'x'.repeat(70), '😀'.repeat(14), '[a](#h1, h2)', 'src/app.ts', 'moved here.txt'];
  const fields = ['title', 'story', 'focus', 'chapters', 'stops', 'hunks', 'prose', 'observations', 'kind', 'note', 'importance', 'icon', 'blurb', 'routine', 'path', 'diagram', 'from', 'to', 'when'];
  const listed = new Set(['chapters', 'stops', 'observations', 'routine', 'diagram']);
  const junk = depth => {
    const kind = dice.next(depth > 5 ? 4 : 6);
    if (kind === 4) return Array.from({ length: dice.next(4) }, () => junk(depth + 1));
    if (kind === 5) return Object.fromEntries(Array.from({ length: dice.next(5) }, () => [dice.pick(fields), junk(depth + 1)]));
    return kind === 3 ? null : kind === 2 ? dice.next(9) : dice.pick(words);
  };
  const drawn = (key, depth) => {
    if (dice.next(12) === 0) return junk(depth);
    if (key === 'hunks') return Array.from({ length: dice.next(20) }, () => dice.next(9) ? `h${dice.next(24)}` : junk(5));
    if (!listed.has(key)) return dice.pick(words);
    const inner = { chapters: ['title', 'icon', 'blurb', 'stops'], stops: ['title', 'hunks', 'importance', 'prose', 'observations'],
      observations: ['kind', 'note'], routine: ['path', 'note'], diagram: ['from', 'to', 'when'] }[key];
    return Array.from({ length: dice.next(11) }, () => Object.fromEntries(inner.map(name => [name, drawn(name, depth + 1)])));
  };
  for (let at = 0; at < 400; at++) {
    const raw = at < 350 ? Object.fromEntries(['title', 'story', 'focus', 'chapters', 'routine', 'diagram'].map(key => [key, drawn(key, 0)])) : junk(0);
    await attempt(`normalize ${at}`, () => schema.normalizeWalkthrough(raw, built.idByAlias, at % 9 ? built.digest.files : undefined));
  }
  for (const text of ['', ' ', null, '{"a":1}', '```json\n{"a":1}\n```', '```\n[1]```  ', 'see {"a":{"b":"}"}} done } }', 'nothing', '{ broken', '} {', '{"a":1} {"b":2}', 'null', '"x"']) {
    await attempt(`json ${text}`, () => schema.parseModelJson(text));
  }

  const symbol = Symbol('s');
  const inputs = [undefined, null, 5, 'x', [], {}, () => {}, { kind: 'working-tree' }, { kind: 'working-tree', scope: 'staged' }, { kind: 'working-tree', scope: 'no' },
    { kind: 'working-tree', scope: 4 }, { kind: 'branch', baseRef: ' main ', headRef: 'topic' }, { kind: 'branch', baseRef: 'main' },
    { kind: 'commit', hash }, { kind: 'commit', hash: hash.toUpperCase() }, { kind: 'commit', hash: 'abc' }, { kind: 'commit', hash: [hash] },
    { kind: 'commit', hash: symbol }, { kind: 'commit' }, { kind: 'commit', hash: { toString: () => hash, toLowerCase() { throw new Error('no'); } } },
    { kind: 'commit', hash: { toString: () => hash, toLowerCase: () => 7 } }, { kind: symbol }, { kind: 'other' }, { kind: 'pr' }, { kind: 'pr', number: '12' },
    { kind: 'pr', number: 1.5 }, { kind: 'pr', number: -1 }, { kind: 'pr', number: Infinity }, { kind: 'pr', number: [3] }, { kind: 'pr', number: 3, revision: hash.toUpperCase(), linked: true },
    { kind: 'pr', number: 3, revision: 'x' }, { kind: 'pr', number: 3, revision: null }, { kind: 'pr', number: 3, linked: 'yes' },
    ...[null, 5, {}, { owner: '', repo: 'r' }, { owner: 'a/b.c', repo: 'r.x' }, { owner: '.a', repo: 'r' }, { owner: 'a..b', repo: 'r' }, { owner: 'a', repo: 'r/s' }, { owner: 'a\n', repo: 'r' }]
      .map(sourceRepo => ({ kind: 'pr', number: 7, sourceRepo, revision: hash }))];
  for (const [at, input] of inputs.entries()) {
    const source = await attempt(`source ${at}`, () => sources.parseSource(input));
    if (!(source instanceof Error)) note(`key ${at}`, sources.sourceKey(source));
  }
  const refused = await attempt('source error', () => { throw new sources.WalkthroughSourceError('m', 409, 'c'); });
  assert.ok(refused instanceof sources.WalkthroughSourceError);

  const selections = [{ kind: 'working-tree', scope: 'all' }, { kind: 'working-tree', scope: 'staged' }, { kind: 'working-tree', scope: 'working' },
    { kind: 'branch', baseRef: 'main', headRef: 'topic' }, { kind: 'commit', hash }];
  for (const source of selections) {
    const result = await attempt(`sections ${sources.sourceKey(source)}`, () => sources.loadSourceSections(dir, source));
    assert.ok(!(result instanceof Error), result.message);
    note(`built ${sources.sourceKey(source)}`, digest.buildDigest(result.sections));
  }
  await attempt('sections no reader', () => sources.loadSourceSections(dir, { kind: 'pr', number: 2 }));
  for (const patch of [diff, '', null, 5]) {
    await attempt('sections pr', () => sources.loadSourceSections(dir, { kind: 'pr', number: 2, revision: hash }, {
      readContext: { provider: 'github' }, getPullRequestDiff: async (...args) => { note('reader', args.slice(1)); return { patch }; } }));
  }
  await attempt('sections missing', () => sources.loadSourceSections(path.join(home, 'none'), selections[0]));

  const context = { provider: 'github', instance: 'https://github.com', accountId: 'a', repositoryId: 'r', bindingRevision: 2, directory: dir, primaryRemote: 'origin' };
  for (const source of [...selections, { kind: 'pr', number: 4 }]) {
    for (const [language, instructions, previousWalkthrough] of [[undefined, undefined, undefined], ['en', '  ', null], ['uk', ` ${'😀'.repeat(2100)}`, { title: 't', chapters: [{ title: 'c', blurb: 'b', stops: [{ title: 's' }] }, { stops: 0 }] }]]) {
      note('prompt', prompt.buildPrompt({ ...built, source, language, instructions, previousWalkthrough }));
    }
  }
  for (const chapters of [[null], [{ stops: 'x' }], [{ stops: [null] }], [], 'x', [[]]]) {
    await attempt('prompt outline', () => prompt.buildPrompt({ ...built, source: selections[0], previousWalkthrough: { title: 1, chapters } }));
  }

  for (const provider of ['github', 'gitlab', 'gitea', 'gerrit', 'forgejo', 'none']) {
    note(`supports ${provider}`, [pulls.supportsChangeRequestPatch(provider), pulls.supportsChangeRequestRevisions(provider)]);
    await attempt('empty diff', () => pulls.getPullRequestDiff(dir, 8, { ...context, provider }, { readChangeRequestPatch: async () => ({ patch: ' ' }) }));
  }
  await attempt('diff unavailable', () => pulls.getPullRequestDiff(dir, 8, context));
  for (const value of [null, {}, { patch: null }, { patch: 5 }, { patch: 'x', meta: { a: 1 } }, 'text', []]) {
    for (const allowEmpty of [false, true]) {
      await attempt('diff', () => pulls.getPullRequestDiff(dir, 8, context, { allowEmpty, revision: hash,
        readChangeRequestPatch: async input => { note('diff input', input); return value; } }));
    }
  }
  await attempt('file unavailable', () => pulls.getPullRequestFileContents(dir, 8, context, { path: 'a', status: 'M' }));
  for (const value of [null, 'x', [1], { original: 'data:image/png;base64,AAEC', modified: 'plain' }, { original: 5 }]) {
    for (const binary of [false, true]) {
      await attempt('file', () => pulls.getPullRequestFileContents(dir, 8, context, { path: 'a', status: 'M', binary, sourceRepo: { owner: 'o', repo: 'r' },
        readChangeRequestFile: async input => { note('file input', input); return value; } }));
    }
  }

  const settingsFile = path.join(process.env.OPENCHAMBER_DATA_DIR, 'settings.json');
  for (const value of [null, {}, { walkthroughModelOverride: ' ' }, { walkthroughModelVariant: 'v' }, { walkthroughModelOverride: ' local/flash ', walkthroughModelVariant: ' fast ' }, { walkthroughModelOverride: 5 }]) {
    fs.writeFileSync(settingsFile, JSON.stringify(value));
    note('settings', [settings.readWalkthroughModelOverride(), settings.readWalkthroughModelVariant()]);
  }
  fs.rmSync(settingsFile);

  const key = { repoRoot: dir, sourceKey: 'k', providerID: 'p', modelID: undefined, files: built.files };
  const scoped = { ...context, linked: true };
  note('canonical', [store.canonicalReadContext(), store.canonicalReadContext(scoped), store.canonicalReadContext({ provider: 'x' })]);
  const names = ['b', 'a', '\ue000', '😀', 'a', 'é'].map((name, at) => ({ path: name, status: `s${at}`, hunks: [{ id: `${at}` }] }));
  note('cache keys', [store.buildCacheKey(key), store.buildCacheKey({ ...key, language: 'en', readContext: scoped }), store.buildCacheKey({ ...key, files: names }), store.buildCacheKey({ ...key, files: names.toReversed() })]);
  const { WALKTHROUGH_DIR, ENTRIES_DIR, POINTERS_DIR } = store.__testing;
  note('store paths', store.__testing);
  fs.mkdirSync(ENTRIES_DIR, { recursive: true });
  for (const [at, value] of ['null', '[]', '{', '{"walkthroughVersion":1}', '{"walkthroughVersion":1,"walkthrough":{"chapters":{}}}', '{"walkthroughVersion":2,"walkthrough":{"chapters":[]}}',
    '{"walkthroughVersion":1,"walkthrough":{"chapters":[]}}', '{"walkthroughVersion":1,"walkthrough":"x"}'].entries()) {
    fs.writeFileSync(path.join(ENTRIES_DIR, `e${at}.json`), value);
    note(`entry ${at}`, store.readCachedWalkthrough(`e${at}`));
  }
  note('entry write', [store.writeCachedWalkthrough('w', { walkthrough: { chapters: [] }, walkthroughVersion: 1 }), store.readCachedWalkthrough('w'), store.readCachedWalkthrough('absent')]);
  note('pointers', [store.writePointer(dir, 'k', { repoRoot: dir, cacheKey: 'w' }), store.writePointer(dir, 'k', { repoRoot: dir, cacheKey: 'c' }, scoped),
    store.readPointer(dir, 'k'), store.readPointer(dir, 'k', context), store.readPointer(dir, 'k', { ...context, accountId: 'b' })]);
  note('pointer files', fs.readdirSync(POINTERS_DIR).sort().map(name => [name, fs.readFileSync(path.join(POINTERS_DIR, name), 'utf8')]));
  store.writePointer(path.join(home, 'deleted'), 'k', { repoRoot: path.join(home, 'deleted'), cacheKey: 'x' });
  fs.writeFileSync(path.join(POINTERS_DIR, 'bad.json'), '{');
  await attempt('pruned', () => store.pruneMissingRepositories());
  note('kept', fs.readdirSync(POINTERS_DIR).sort());
  fs.rmSync(WALKTHROUGH_DIR, { recursive: true });
  await attempt('pruned nothing', () => store.pruneMissingRepositories());
  fs.mkdirSync(ENTRIES_DIR, { recursive: true });
  for (let at = 0; at < 204; at++) {
    const file = path.join(ENTRIES_DIR, `old${at}.json`);
    fs.writeFileSync(file, '{}');
    fs.utimesSync(file, 1000 + (at * 7) % 50, 1);
  }
  fs.rmSync(path.join(ENTRIES_DIR, 'old0.json'));
  fs.mkdirSync(path.join(ENTRIES_DIR, 'old0.json'));
  fs.utimesSync(path.join(ENTRIES_DIR, 'old0.json'), 1, 1);
  store.writeCachedWalkthrough('fresh', { walkthrough: { chapters: [] } });
  note('evicted', fs.readdirSync(ENTRIES_DIR).sort());
  fs.rmSync(WALKTHROUGH_DIR, { recursive: true });
  fs.writeFileSync(WALKTHROUGH_DIR, 'file');
  note('blocked', [store.writeCachedWalkthrough('k', {}), store.writePointer(dir, 'k', { repoRoot: dir, cacheKey: 'k' }), store.readPointer(dir, 'k')]);
  fs.rmSync(WALKTHROUGH_DIR);

  note('limits', [0, 3, 1000, -4, NaN].map(api.__testing.generationTimeoutMs));
  note('tokens', [[0, null], [100000, null], [1e6, 50000], [NaN, 10], [200001, 0]].map(([contextTokens, outputTokenLimit]) => api.__testing.walkthroughOutputTokens({ contextTokens, outputTokenLimit })));

  const client = await load('small-model/client');
  const server = await model();
  const local = { directory: dir, source: { kind: 'working-tree' }, model: 'local/flash' };
  const get = (label, extra = {}, deps) => attempt(label, () => api.getWalkthrough({ ...local, ...extra }, deps));
  const generate = (label, extra = {}, deps) => attempt(label, () => api.generateWalkthrough({ ...local, ...extra }, deps));
  const say = value => { server.reply = (_, send) => send(200, { data: { text: Object(value) instanceof String ? value : JSON.stringify(value) } }); };
  await get('get offline');
  await generate('generate offline');
  client.configureOpenCodeRuntimeProviders({ buildOpenCodeUrl: () => server.url, getOpenCodeAuthHeaders: () => ({}), getDefaultDirectory: () => dir });
  await get('get empty');
  await get('get tiny', { model: 'local/tiny' });
  await generate('generate tiny', { model: 'local/tiny' });
  await get('get missing model', { model: 'local/none' });
  await get('get instructions', {}, { readWalkthroughInstructions: async () => ' short ' });
  await get('get broken instructions', {}, { readWalkthroughInstructions: async () => { throw new Error('denied'); } });
  await generate('generate broken instructions', {}, { readWalkthroughInstructions: async () => { throw new Error('denied'); } });
  say(answer(['h3', 'h1', 'h2', 'h1', 'zz']));
  const first = await generate('generate', { language: 'uk-UA' }, { readWalkthroughInstructions: async () => ' short ' });
  await generate('generate cached', { language: 'uk' });
  await generate('generate forced', { language: 'uk', force: true });
  await get('get generated', { language: 'uk' });
  await get('get other language', { language: 'de' });
  await get('get other scope', { source: { kind: 'working-tree', scope: 'staged' } });
  write('src/app.ts', 'changed\n');
  await get('get stale', { language: 'uk' });
  await generate('generate over previous', { language: 'uk' });
  for (const text of ['no json', '{"chapters":[]}']) {
    say(text);
    await generate(`generate unusable ${text}`, { force: true });
  }
  server.reply = (_, send) => send(500, { _tag: 'Failure', message: 'down' });
  await generate('generate failing', { force: true });
  server.reply = (_, send) => send(400, { _tag: 'InvalidRequestError', message: 'schema' });
  await generate('generate refusing', { force: true });

  let release;
  let started;
  const reached = new Promise(resolve => { started = resolve; });
  server.reply = (_, send) => { started(); release = () => send(200, { data: { text: JSON.stringify(answer(['h1'])) } }); };
  const running = Promise.all([1, 2].map(() => api.generateWalkthrough({ ...local, force: true }).catch(error => error)));
  await reached;
  const { repoRoot, sourceKey } = await api.getRepositoryRootFor(dir, local.source);
  note('running', [api.getGenerationStage(repoRoot, sourceKey), api.isGenerating(repoRoot, sourceKey), api.getGenerationStage(repoRoot, 'other')]);
  const sent = server.requests.length;
  await attempt('cancel', () => api.cancelWalkthroughGeneration(local));
  release();
  const settled = await running;
  note('joined', settled);
  assert.equal(settled[0], settled[1]);
  assert.equal(server.requests.length, sent);
  await attempt('cancel idle', () => api.cancelWalkthroughGeneration(local));
  note('idle', [api.getGenerationStage(repoRoot, sourceKey), api.isGenerating(repoRoot, sourceKey)]);

  const pull = { source: { kind: 'pr', number: 6, linked: true }, readContext: scoped };
  const patch = { getPullRequestDiff: async (...args) => { note('pr args', args.slice(1)); return { patch: diff }; } };
  for (const change of [undefined, { ...scoped, provider: 'none' }, { ...scoped, bindingRevision: '2' }, { ...scoped, primaryRemote: null }]) {
    await get('get untrusted', { ...pull, readContext: change }, patch);
  }
  say(answer(['h2']));
  const pr = await generate('generate pr', pull, patch);
  note('pr context', [pr.readContext, (await api.getRepositoryRootFor(dir, pull.source, scoped)).readContext]);
  await get('get pr', pull, patch);
  await generate('generate commit', { source: { kind: 'commit', hash } });
  git('reset', '-q', '--hard');
  git('clean', '-fdq');
  await generate('generate clean');
  await get('get clean');
  write('bun.lock', 'ccc\n');
  await generate('generate only generated');
  await get('get only generated');
  const saved = fs.readdirSync(ENTRIES_DIR).sort();
  note('saved', saved.map(name => [name, fs.readFileSync(path.join(ENTRIES_DIR, name), 'utf8')]));
  note('saved pointers', fs.readdirSync(POINTERS_DIR).sort().map(name => [name, fs.readFileSync(path.join(POINTERS_DIR, name), 'utf8')]));
  const damaged = path.join(ENTRIES_DIR, saved[0]);
  for (const chapters of [[null], [{}], [{ stops: 'x' }], [{ stops: '' }], [{ stops: [null] }], [{ stops: [{}] }], [{ stops: [{ hunkIds: 'x' }] }], [{ stops: [{ id: 1, hunkIds: [5, null] }] }]]) {
    const pointer = store.readPointer(repoRoot, sourceKey);
    fs.writeFileSync(path.join(ENTRIES_DIR, `${pointer.cacheKey}.json`), JSON.stringify({ walkthroughVersion: 1, walkthrough: { chapters } }));
    await get('get damaged', { model: 'local/none' });
  }
  assert.ok(fs.existsSync(damaged));
  assert.ok(first.walkthrough.chapters.length);
  server.paused = { name: 'x', code: 'opencode_trust_required', directory: dir, error: 'paused' };
  (client.resetOpenCodeRuntimeProviders ?? (() => {}))();
  await get('get paused');
  await generate('generate paused');
  server.paused = null;
  note('model requests', sorted(server.requests));

  const express = createRequire(path.resolve(root, 'index.js'))('express');
  const app = express();
  app.use(express.json());
  app.set('trust proxy', false);
  const service = { ...api, ...pulls, getPullRequestDiff: (directory, number, readContext, options) => pulls.getPullRequestDiff(directory, number, readContext,
    { ...options, readChangeRequestPatch: async input => { note('route patch', input); return { patch: number === 9 ? '' : diff }; } }),
  getPullRequestFileContents: (directory, number, readContext, options) => pulls.getPullRequestFileContents(directory, number, readContext,
    { ...options, readChangeRequestFile: async input => { note('route file', input); return { original: 'data:a/b;base64,AA==', modified: null }; } }) };
  let validate = async input => { note('route context', input); return { ...context, provider: input.provider ?? 'github' }; };
  loaded.routes.registerWalkthroughRoutes(app, { getWalkthroughService: async () => service, validateReadContext: input => validate(input) });
  const bare = express();
  loaded.routes.registerWalkthroughRoutes(bare, { getWalkthroughService: async () => { throw new Error('missing'); } });
  const servers = [app, bare].map(handler => handler.listen(0, '127.0.0.1'));
  await Promise.all(servers.map(item => item.listening || once(item, 'listening')));
  const ask = async (route, query, body, at = 0) => {
    const search = new URLSearchParams(Object.entries(query).map(([name, value]) => [name, Object(value) instanceof String ? value : JSON.stringify(value)]));
    const response = await fetch(`http://127.0.0.1:${servers[at].address().port}/api/walkthrough${route}?${search}`,
      body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
    note(`${body ? 'POST' : 'GET'} ${route} ${JSON.stringify(query)} ${JSON.stringify(body)}`, [response.status, response.headers.get('content-type'), await response.text()]);
  };
  const tree = { kind: 'working-tree' };
  const change = { kind: 'pr', number: 6 };
  for (const route of ['', '/pr-diff', '/pr-file', '/progress']) {
    for (const query of [{}, { directory: dir }, { directory: dir, source: '{' }, { directory: dir, source: tree, model: 'local/flash', providerID: ' ', language: 'uk' },
      { directory: ` ${dir} `, source: change, path: ' a ', previousPath: ' b ', status: 'R', binary: 'true', provider: 'github', bindingRevision: '2' },
      { directory: dir, source: { ...change, linked: true, number: 9 }, path: 'a' }, { directory: dir, source: { ...change, revision: hash }, provider: 'gitea', path: 'a' },
      { directory: dir, source: { ...change, revision: hash }, provider: 'gitlab', path: 'a' }, { directory: dir, source: change, provider: 'none' },
      { directory: dir, source: { ...change, sourceRepo: { owner: '', repo: 'r' } }, path: 'a' }]) {
      await ask(route, query);
    }
  }
  say(answer(['h1']));
  write('src/new.ts', 'export const added = 22;\n');
  for (const route of ['/generate', '/cancel']) {
    for (const body of [{}, [], { directory: 5 }, { directory: dir }, { directory: dir, source: tree, model: 'local/flash', force: 1 }, { directory: dir, source: change, provider: 'none' },
      { directory: dir, source: change, providerID: 'x'.repeat(201) }]) {
      await ask(route, {}, body);
    }
  }
  for (const error of [{ code: 'INVALID_SOURCE_CONTROL_BINDING' }, { code: 'UNSUPPORTED_SOURCE_CONTROL_REPOSITORY', message: 'm' }, { status: 418, message: 't', model: { a: 1 }, requiredChars: 5, availableChars: NaN },
    { code: 'trust-required', statusCode: 403 }, { statusCode: 'x', code: 'c' }]) {
    validate = async () => { throw error; };
    await ask('', { directory: dir, source: change });
  }
  await ask('', { directory: dir, source: change }, undefined, 1);
  await ask('', { directory: dir, source: tree }, undefined, 1);

  let aborted;
  const waiting = new Promise(resolve => { aborted = resolve; });
  server.reply = (_, send) => { aborted(() => send(200, { data: { text: JSON.stringify(answer(['h1'])) } })); };
  const leave = new AbortController();
  const dropped = fetch(`http://127.0.0.1:${servers[0].address().port}/api/walkthrough/generate`, { method: 'POST', signal: leave.signal,
    headers: { 'content-type': 'application/json' }, body: JSON.stringify({ directory: dir, source: tree, model: 'local/flash', force: true }) }).catch(error => error.name);
  const finish = await waiting;
  leave.abort();
  note('disconnected', await dropped);
  finish();
  while (api.isGenerating(repoRoot, sourceKey)) await new Promise(resolve => setTimeout(resolve, 20));
  await get('get after disconnect');
  note('console', logged);
  for (const item of [...servers, server.http]) {
    item.close();
    item.closeAllConnections();
  }
  const stable = text => text.replaceAll(server.url.slice(0, -1), 'http://opencode').replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g, 'DATE').replace(/\.\d+\.\d+\.tmp/g, '.TMP');
  return JSON.parse(stable(JSON.stringify(log)));
}

if (process.send) {
  const [root, home, output] = process.argv.slice(2);
  fs.writeFileSync(output, JSON.stringify(await exercise(root, home)));
  process.exit(0);
}

const [server, reference] = process.argv.slice(2);
const work = fs.mkdtempSync(path.join(tmpdir(), 'walkthrough-'));
try {
  const results = [];
  for (const [at, root] of [reference, server].entries()) {
    const home = path.join(work, 'home');
    fs.mkdirSync(path.join(home, 'data'), { recursive: true });
    const output = path.join(work, `${at}.json`);
    const child = fork(fileURLToPath(import.meta.url), [root, home, output], { env: { ...process.env, HOME: home, OPENCHAMBER_DATA_DIR: path.join(home, 'data') } });
    const [code] = await once(child, 'exit');
    assert.equal(code, 0, `${root} exited with ${code}`);
    results.push(JSON.parse(fs.readFileSync(output, 'utf8')));
    fs.rmSync(home, { recursive: true, force: true });
  }
  const [expected, actual] = results;
  for (let at = 0; at < Math.max(expected.length, actual.length); at++) {
    const [mine, theirs] = [actual, expected].map(list => JSON.stringify(list[at]) ?? '');
    if (mine === theirs) continue;
    let start = 0;
    while (mine[start] === theirs[start]) start++;
    assert.fail(`Different result ${at}, ${expected[at]?.[0]}\n${mine.slice(Math.max(0, start - 60), start + 240)}\n${theirs.slice(Math.max(0, start - 60), start + 240)}`);
  }
  console.log(`Walkthrough: ${expected.length} results match, including git sources, prompts, cache files, generation, cancellation and HTTP routes`);
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
