// Walkthrough generation, cache, model refusals, progress, cancel and PR refusals.
import { createHash } from 'node:crypto';
import type { Json } from '../../model.ts';
import type { Control } from '../opencode.ts';
import type { Ask, Scene, Step } from '../play.ts';

const dir = '/p/project';
const other = '/p/other';
const WT = { kind: 'working-tree', scope: 'all' };
const STAGED = { kind: 'working-tree', scope: 'staged' };
const WORKING = { kind: 'working-tree', scope: 'working' };
const WALK = '/api/walkthrough';
const GEN = `${WALK}/generate`;
const PROGRESS = `${WALK}/progress`;
const CANCEL = `${WALK}/cancel`;
const q = (value: Json) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value));
const get = (path: string, more: Partial<Ask> = {}): Ask => ({ path, ...more });
const send = (method: string, path: string, body?: Json, more: Partial<Ask> = {}): Ask => ({ method, path, ...(body === undefined ? {} : { body }), ...more });
const post = (path: string, body?: Json, more: Partial<Ask> = {}): Ask => send('POST', path, body, more);
const raw = (method: string, path: string, text: string, type?: string, more: Partial<Ask> = {}): Ask => ({ method, path, raw: text, ...(type === undefined ? {} : { type }), ...more });
const walkGet = (more: Record<string, string> = {}): string => `${WALK}?${new URLSearchParams({ directory: dir, source: JSON.stringify(WT), ...more })}`;
const progressGet = (more: Record<string, string> = {}, directory = dir): string => `${PROGRESS}?directory=${encodeURIComponent(directory)}&source=${q(WT)}${Object.keys(more).length ? `&${new URLSearchParams(more)}` : ''}`;
const genBody = (more: Record<string, Json> = {}): Json => ({ directory: dir, source: WT, ...more });
const modelAnswer = (text: string, more: Record<string, Json> = {}): Control => ({ do: 'answer', match: 'POST /api/experimental/generate/text', status: 200, body: { data: { text } }, ...more });
const failAnswer = (status: number, body: Json, times = 1): Control => ({ do: 'answer', match: 'POST /api/experimental/generate/text', status, body, times });
const setOc = (path: string, body: Json): Step => ({ opencode: { do: 'set', path, body } });
const walk = (hunks: string[] = ['h1'], more: Record<string, Json> = {}): string => JSON.stringify({
  title: 'Add a greeting', focus: 'People now see a greeting.', chapters: [{ title: 'Greeting', icon: 'doc', blurb: 'Shows a greeting.', stops: [{ title: 'Greeting text', hunks, importance: 'critical', prose: 'The app shows a greeting where it stayed silent.', observations: [{ kind: 'decision', note: 'A new user-facing string.' }] }] }], routine: [], ...more,
});
const model = (id: string, enabled = true, variants: Json[] = [{ id: 'high' }, { id: 'low' }]): Json => ({ id, modelID: id, providerID: 'stub', name: id, enabled, status: 'active', package: '@ai-sdk/openai-compatible', cost: [{ input: 1, output: 2, cache: { read: 0, write: 0 } }], limit: { context: 100000, output: 1000 }, capabilities: { tools: true, input: ['text', 'image'], output: ['text'] }, variants, time: { released: 0 } });
const patch = (file: string, before: string[], after: string[]): string => `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1,${before.length} +1,${after.length} @@\n${before.map((line) => `-${line}`).join('\n')}\n${after.map((line) => `+${line}`).join('\n')}\n`;
const simpleRepo = (file = 'src/app.ts', before = ['const a = 1;'], after = ['const a = 1;', 'const b = 2;']) => ({
  files: { [`project/${file}`]: `${before.join('\n')}\n`, 'project/change.patch': patch(file, before, after) },
  repo: [['apply', 'change.patch']],
});
const pointerName = (sourceKey: string, repoRoot = dir) => createHash('sha256').update(`${repoRoot}\0${sourceKey}`).digest('hex');
const entry = (walkthrough: Json, more: Record<string, Json> = {}): Json => ({ walkthroughVersion: 1, cacheKey: 'hand-edited', generatedAt: '2025-01-01T00:00:00.000Z', repoRoot: dir, sourceKey: 'working-tree:all', model: { providerID: 'stub', modelID: 'alpha', source: 'config' }, language: 'en', walkthrough, ...more });
const walked = { title: 'Hand edited', focus: 'Hand edited focus', chapters: [{ id: 'chapter-1', title: 'Part', icon: 'doc', blurb: '', stops: [{ id: 'stop-1-1', title: 'Step', hunkIds: ['unstaged:src/app.ts:00000000'], importance: 'normal', prose: 'Hand written.', observations: [] }] }], routine: [], droppedAnchors: 0 };
const roles = ['none', 'wrong cookie', 'foreign origin', 'no origin', 'device', 'hub', 'revoked'] as const;
const scene = (id: string, steps: Step[], more: Partial<Scene> = {}): Scene => ({ id, steps, ...more });
const newPatch = 'diff --git a/scratch.tmp b/scratch.tmp\nnew file mode 100644\n--- /dev/null\n+++ b/scratch.tmp\n@@ -0,0 +1,2 @@\n+untracked text\n+second line\n';
const richPatch = patch('src/deleted.ts', ['gone one', 'gone two'], []);
const renamePatch = patch('src/fresh.ts', ['renamed one'], ['renamed one', 'renamed two']);
const stagedPatch = patch('src/staged.ts', ['const s = 1;'], ['const s = 1;', 'const s = 2;']);
const workingPatch = patch('src/app.ts', ['const a = 1;'], ['const a = 1;', 'const a = 2;']);
const lockPatch = patch('bun.lock', ['lock old'], ['lock old', 'lock new']);
const richFiles = {
  'project/src/app.ts': 'const a = 1;\n', 'project/src/staged.ts': 'const s = 1;\n', 'project/src/old-name.ts': 'renamed one\n',
  'project/src/deleted.ts': 'gone one\ngone two\n', 'project/bun.lock': 'lock old\n',
  'project/working.patch': workingPatch, 'project/staged.patch': stagedPatch, 'project/rename.patch': renamePatch, 'project/delete.patch': richPatch, 'project/lock.patch': lockPatch, 'project/new.patch': newPatch,
};
const richRepo = [['mv', 'src/old-name.ts', 'src/fresh.ts'], ['apply', 'rename.patch'], ['add', 'src/fresh.ts'], ['rm', '-q', 'src/deleted.ts'], ['apply', 'staged.patch'], ['add', 'src/staged.ts'], ['apply', 'working.patch'], ['apply', 'lock.patch'], ['add', 'bun.lock'], ['apply', 'new.patch']];

export const scenes: Scene[] = [
  scene('walk-good-cache-force', [
    { opencode: modelAnswer(walk()) },
    get(walkGet()), post(GEN, genBody()), get(walkGet()), get(walkGet({ unknown: '1' })), post(GEN, genBody()),
    { opencode: modelAnswer(walk()) }, post(GEN, genBody({ force: true })), get(walkGet()),
  ], { ...simpleRepo(), watch: ['^walkthroughs/'] }),
  scene('walk-model-from-settings-and-language', [
    { opencode: modelAnswer(walk()) },
    get(walkGet({ language: 'uk' })),
    post(GEN, genBody({ language: 'uk' })),
    get(walkGet({ language: 'uk' })), get(walkGet()),
    { opencode: modelAnswer(walk()) }, post(GEN, genBody({ language: 'de', force: true })), get(walkGet({ language: 'de' })),
  ], { ...simpleRepo(), settings: { walkthroughModelOverride: 'stub/beta', walkthroughModelVariant: 'high' }, watch: ['^walkthroughs/'] }),
  scene('walk-explicit-model-over-settings', [
    { opencode: modelAnswer(walk()) }, post(GEN, genBody({ model: 'stub/small' })), get(walkGet()),
    { opencode: modelAnswer(walk()) }, post(GEN, genBody({ model: 'stub/beta', force: true })),
  ], { ...simpleRepo(), settings: { walkthroughModelOverride: 'stub/beta', walkthroughModelVariant: 'high' }, watch: ['^walkthroughs/'] }),
  scene('walk-explicit-model-provider-pick', [
    { opencode: modelAnswer(walk()) }, post(GEN, genBody({ providerID: 'stub', modelID: 'beta' })), get(walkGet()),
  ], { ...simpleRepo(), watch: ['^walkthroughs/'] }),
  scene('walk-schema-fallback-remembered', [
    { opencode: failAnswer(400, { message: "messages must contain the word 'json'", reason: 'invalid_request', status: 400 }) },
    { opencode: modelAnswer(walk()) },
    post(GEN, genBody()),
    get(walkGet()),
    { opencode: modelAnswer(walk()) }, post(GEN, genBody({ force: true })),
  ], { ...simpleRepo(), watch: ['^walkthroughs/'] }),
  scene('walk-broken-json', [
    { opencode: modelAnswer('this is not json', { times: 3 }) },
    post(GEN, genBody()),
    get(walkGet()),
  ], { ...simpleRepo(), watch: ['^walkthroughs/'] }),
  scene('walk-wrong-shape-and-unknown-hunks', [
    { opencode: modelAnswer(JSON.stringify({ title: 'No chapters', focus: 'x', chapters: [], routine: [] })) }, post(GEN, genBody()), get(walkGet()),
    { opencode: modelAnswer(walk(['h99'])) }, post(GEN, genBody({ force: true })),
    { opencode: modelAnswer(walk(['h1', 'h7'])) }, post(GEN, genBody({ force: true })),
  ], { ...simpleRepo(), watch: ['^walkthroughs/'] }),
  scene('walk-length-refusal', [
    { opencode: failAnswer(400, { message: 'prompt is too long: maximum context length is 128000 tokens', reason: 'provider_error', status: 400 }) },
    post(GEN, genBody()), get(walkGet()),
    { opencode: failAnswer(413, { message: 'payload too large' }) }, post(GEN, genBody({ force: true })),
  ], { ...simpleRepo() }),
  scene('walk-no-model', [
    setOc('/api/model', { data: [] }), setOc('/api/model/default', { data: null }),
    get(walkGet()), post(GEN, genBody()), get(progressGet()), post(CANCEL, { directory: dir, source: WT }), get(walkGet({ model: 'stub/beta' })),
  ], { ...simpleRepo() }),
  scene('walk-no-login', [
    setOc('/api/model', { data: [model('alpha', false)] }), setOc('/api/model/default', { data: model('alpha', false) }),
    get(walkGet()), post(GEN, genBody()), get(walkGet({ model: 'stub/missing' })),
  ], { ...simpleRepo() }),
  scene('walk-trust-required', [
    { opencode: { do: 'answer', match: '^GET /api/plugin', status: 403, body: { code: 'opencode_trust_required', directory: dir }, times: 100 } },
    get(walkGet()), post(GEN, genBody()),
  ], { ...simpleRepo() }),
  scene('walk-empty-diff', [
    get(walkGet()), post(GEN, genBody()), get(progressGet()), headOr(walkGet()),
  ], { repo: [] }),
  scene('walk-only-generated', [
    { opencode: modelAnswer(walk(['h1'])) }, get(walkGet()), post(GEN, genBody()),
  ], { files: { 'project/bun.lock': 'lock old\n', 'project/lock.patch': lockPatch }, repo: [['apply', 'lock.patch']] }),
  scene('walk-untracked-only-scope', [
    get(`${WALK}?directory=${encodeURIComponent(dir)}&source=${q(WORKING)}`),
    get(`${WALK}?directory=${encodeURIComponent(dir)}&source=${q(STAGED)}`),
    get(`${WALK}?directory=${encodeURIComponent(dir)}&source=${q(WT)}`),
  ], { files: { 'project/new.patch': newPatch }, repo: [['apply', 'new.patch']] }),
  scene('walk-many-files', [
    get(walkGet()), get(`${WALK}?directory=${encodeURIComponent(dir)}&source=${q(STAGED)}`), get(`${WALK}?directory=${encodeURIComponent(dir)}&source=${q(WORKING)}`),
    { opencode: modelAnswer(walk(['h1'], { routine: [{ path: 'src/staged.ts', note: 'Staged edit' }, { path: 'missing.ts', note: 'Not in diff' }] })) },
    post(GEN, genBody()), get(walkGet()),
  ], { files: richFiles, repo: richRepo, watch: ['^walkthroughs/'] }),
  scene('walk-branch-and-commit-source', [
    get(`${WALK}?directory=${encodeURIComponent(dir)}&source=${q({ kind: 'branch', baseRef: 'main', headRef: 'feature' })}`),
    get('/api/git/log?directory=/p/project&all=true', { keep: { commit: 'all.0.hash' }, aside: true }),
    { opencode: modelAnswer(walk(['h1'])) }, post(GEN, { directory: dir, source: { kind: 'branch', baseRef: 'main', headRef: 'feature' } }),
    { opencode: modelAnswer(walk(['h1'])) }, post(GEN, { directory: dir, source: { kind: 'commit', hash: '{{commit}}' } }),
    get(`${WALK}?directory=${encodeURIComponent(dir)}&source=%7B%22kind%22%3A%22commit%22%2C%22hash%22%3A%22{{commit}}%22%7D`),
  ], { files: { 'project/src/app.ts': 'const a = 1;\n', 'project/feature.patch': patch('src/app.ts', ['const a = 1;'], ['const a = 1;', 'const feature = true;']) },
    repo: [['checkout', '-q', '-b', 'feature'], ['apply', 'feature.patch'], ['add', '-A'], ['commit', '-q', '-m', 'Feature']], watch: ['^walkthroughs/'] }),
  scene('walk-restart-keeps-store', [
    { opencode: modelAnswer(walk()) }, post(GEN, genBody()), get(walkGet()),
    { restart: 'stop' },
    get(walkGet()), post(GEN, genBody()), get(progressGet()), get(walkGet({ language: 'uk' })),
  ], { ...simpleRepo(), watch: ['^walkthroughs/'] }),
  scene('walk-progress-and-cancel', [
    get(progressGet()),
    // The model never answers: only the cancel ends this generation.
    { opencode: { do: 'answer', match: 'POST /api/experimental/generate/text', hang: true } },
    post(GEN, genBody(), { later: 'gen' }),
    { until: { sent: '/api/experimental/generate/text' }, within: 30_000 },
    get(progressGet()), get(walkGet()), post(CANCEL, { directory: dir, source: WT }),
    { answer: 'gen' },
    get(progressGet()), post(CANCEL, { directory: dir, source: WT }),
  ], { ...simpleRepo() }),
  scene('walk-progress-retry-then-done', [
    { opencode: failAnswer(400, { message: 'schema not supported', reason: 'invalid_request', status: 400 }) },
    { opencode: modelAnswer(walk(), { delay: 800 }) },
    post(GEN, genBody(), { later: 'slow' }),
    { until: { sent: '/api/experimental/generate/text', times: 2 } },
    get(progressGet()),
    { answer: 'slow' },
    get(walkGet()), get(progressGet()),
  ], { ...simpleRepo(), watch: ['^walkthroughs/'] }),
  scene('walk-two-generations-together', [
    { opencode: modelAnswer(walk(), { delay: 500 }) },
    { together: [post(GEN, genBody()), post(GEN, genBody())] },
    get(walkGet()), get(progressGet()),
  ], { ...simpleRepo(), watch: ['^walkthroughs/'] }),
  scene('walk-stale-after-edit', [
    { opencode: modelAnswer(walk()) }, post(GEN, genBody()), get(walkGet()),
    { file: '../project/src/app.ts', text: 'const a = 1;\nconst b = 2;\nconst c = 3;\n' },
    get(walkGet()), get(`${WALK}?directory=${encodeURIComponent(dir)}&source=${q(WT)}&language=en`),
    { opencode: modelAnswer(walk()) }, post(GEN, genBody({ force: true })),
  ], { ...simpleRepo(), watch: ['^walkthroughs/'] }),
  scene('walk-store-missing-and-hand-edited', [
    get(walkGet()),
  ], { ...simpleRepo() }),
  scene('walk-store-hand-edited-valid', [
    get(walkGet()), get(`${WALK}?directory=${encodeURIComponent(dir)}&source=${q(WT)}&unknown=yes`),
  ], {
    ...simpleRepo(),
    files: { ...simpleRepo().files, [`data/walkthroughs/entries/hand-edited.json`]: entry(walked), [`data/walkthroughs/pointers/${pointerName('working-tree:all')}.json`]: { repoRoot: dir, cacheKey: 'hand-edited', sourceKey: 'working-tree:all', generatedAt: '2025-01-01T00:00:00.000Z' } },
    watch: ['^walkthroughs/'],
  }),
  scene('walk-store-malformed-pointer', [
    get(walkGet()),
  ], { ...simpleRepo(), files: { [`data/walkthroughs/pointers/${pointerName('working-tree:all')}.json`]: '{' }, watch: ['^walkthroughs/'] }),
  // The first request clears what is kept for folders that are gone.
  scene('walk-store-folder-gone', [
    { look: 'start' }, get('/api/walkthrough?directory=/p/project'), { sleep: 1500 }, { look: 'refused' }, get(progressGet()), { sleep: 1500 }, { look: 'after' },
  ], { ...simpleRepo(), files: Object.fromEntries(([['a', '/p/gone'], ['b', dir], ['c', 7], ['d', '/p/project/a.txt/inside'], ['e', '']] as [string, Json][]).map(([name, repoRoot]) => [`data/walkthroughs/pointers/${name}.json`, { repoRoot, cacheKey: 'x', sourceKey: 'working-tree:all' }])), watch: ['^walkthroughs/'] }),
  scene('walk-store-pointer-bad-shape', [
    get(walkGet()),
  ], { ...simpleRepo(), files: { [`data/walkthroughs/pointers/${pointerName('working-tree:all')}.json`]: { cacheKey: 7 }, [`data/walkthroughs/entries/7.json`]: entry(walked) }, watch: ['^walkthroughs/'] }),
  scene('walk-store-points-to-missing-entry', [
    get(walkGet()),
  ], { ...simpleRepo(), files: { [`data/walkthroughs/pointers/${pointerName('working-tree:all')}.json`]: { repoRoot: dir, cacheKey: 'gone', sourceKey: 'working-tree:all' } }, watch: ['^walkthroughs/'] }),
  scene('walk-store-entry-bad-version', [
    get(walkGet()),
  ], { ...simpleRepo(), files: { [`data/walkthroughs/entries/hand-edited.json`]: entry(walked, { walkthroughVersion: 2 }), [`data/walkthroughs/pointers/${pointerName('working-tree:all')}.json`]: { repoRoot: dir, cacheKey: 'hand-edited', sourceKey: 'working-tree:all' } }, watch: ['^walkthroughs/'] }),
  scene('walk-store-entry-malformed-chapter', [
    get(walkGet()),
  ], { ...simpleRepo(), files: { [`data/walkthroughs/entries/hand-edited.json`]: entry({ title: 'Bad', chapters: [{ stops: null }] }), [`data/walkthroughs/pointers/${pointerName('working-tree:all')}.json`]: { repoRoot: dir, cacheKey: 'hand-edited', sourceKey: 'working-tree:all' } }, watch: ['^walkthroughs/'] }),
];

const queryGet = (base: string, params: Record<string, string>): string => `${base}?${new URLSearchParams(params)}`;
const prDiffGet = (params: Record<string, string>): string => queryGet(`${WALK}/pr-diff`, params);
const prFileGet = (params: Record<string, string>): string => queryGet(`${WALK}/pr-file`, params);
const ctx = { provider: 'github', instance: 'github.com', accountId: 'github.com#7', repositoryId: 'repo-1', bindingRevision: '3', primaryRemote: 'origin' };
const withCtx = (base: Record<string, string>, over: Record<string, string | undefined> = {}): Record<string, string> => {
  const out: Record<string, string> = { ...base };
  for (const [key, value] of Object.entries({ ...ctx, ...over })) if (value !== undefined) out[key] = value;
  return out;
};
const noCtx = (base: Record<string, string>, remove: string[]): Record<string, string> => {
  const out: Record<string, string> = { ...base, ...ctx };
  for (const key of remove) delete out[key];
  return out;
};
const prSrc = JSON.stringify({ kind: 'pr', number: 22 });
const prBase = { directory: dir, source: prSrc };
const many = (length: number, char = 'x') => char.repeat(length);

scenes.push(
  scene('walk-get-validation', [
    get(`/api/walkthrough`),
    get(`/api/walkthrough?directory=`),
    get(`/api/walkthrough?directory=a&directory=b`),
    get(queryGet(`/api/walkthrough`, { directory: '  ', source: JSON.stringify(WT) })),
    get(queryGet(`/api/walkthrough`, { directory: '/p/nonexistent', source: JSON.stringify(WT) })),
    get(queryGet(`/api/walkthrough`, { directory: other, source: JSON.stringify(WT) })),
    get(queryGet(`/api/walkthrough`, { directory: `${dir} `, source: JSON.stringify(WT) })),
    get(queryGet(`/api/walkthrough`, { directory: dir })),
    get(queryGet(`/api/walkthrough`, { directory: dir, source: '' })),
    get(queryGet(`/api/walkthrough`, { directory: dir, source: '{' })),
    get(queryGet(`/api/walkthrough`, { directory: dir, source: 'null' })),
    get(queryGet(`/api/walkthrough`, { directory: dir, source: '7' })),
    get(queryGet(`/api/walkthrough`, { directory: dir, source: '{}' })),
    get(queryGet(`/api/walkthrough`, { directory: dir, source: JSON.stringify({ kind: 'working-tree', scope: 'bad' }) })),
    get(queryGet(`/api/walkthrough`, { directory: dir, source: JSON.stringify({ kind: 'working-tree', scope: 7 }) })),
    get(queryGet(`/api/walkthrough`, { directory: dir, source: JSON.stringify({ kind: 'working-tree', scope: null }) })),
    get(queryGet(`/api/walkthrough`, { directory: dir, source: JSON.stringify({ kind: 'branch' }) })),
    get(queryGet(`/api/walkthrough`, { directory: dir, source: JSON.stringify({ kind: 'branch', baseRef: '  ', headRef: 'feature' }) })),
    get(queryGet(`/api/walkthrough`, { directory: dir, source: JSON.stringify({ kind: 'branch', baseRef: 'main', headRef: 'missing' }) })),
    get(queryGet(`/api/walkthrough`, { directory: dir, source: JSON.stringify({ kind: 'commit', hash: 'abc' }) })),
    get(queryGet(`/api/walkthrough`, { directory: dir, source: JSON.stringify({ kind: 'commit', hash: 'a'.repeat(40) }) })),
    get(queryGet(`/api/walkthrough`, { directory: dir, source: JSON.stringify({ kind: 'pr', number: 22 }) })),
    get(queryGet(`/api/walkthrough`, { directory: dir, source: JSON.stringify({ kind: 'pr', number: 0 }) })),
    get(queryGet(`/api/walkthrough`, { directory: dir, source: JSON.stringify({ kind: 'weird' }) })),
    get(`${WALK}/?directory=${encodeURIComponent(dir)}&source=${q(WT)}&unknown=yes`),
    { method: 'HEAD', path: `${WALK}/?directory=${encodeURIComponent(dir)}&source=${q(WT)}` },
    send('PUT', WALK, { directory: dir, source: WT }),
    send('DELETE', `${WALK}?directory=${encodeURIComponent(dir)}&source=${q(WT)}`),
    send('POST', WALK, { directory: dir, source: WT }),
    get(walkGet({ providerID: many(201) })),
    get(walkGet({ providerID: many(200), modelID: many(200) })),
    get(walkGet({ providerID: '  ' })),
    get(walkGet({ modelID: many(201) })),
    get(walkGet({ language: 'constructor' })),
    get(walkGet({ language: 'uk-UA' })),
    get(walkGet({ language: 'мова' })),
    get(walkGet({ language: many(1000) })),
  ], { ...simpleRepo() }),
  scene('walk-generate-validation', [
    { method: 'POST', path: GEN },
    raw('POST', GEN, 'null'),
    raw('POST', GEN, '[]'),
    raw('POST', GEN, '{'),
    raw('POST', GEN, '"text"'),
    raw('POST', GEN, '{"directory":"/p/project"}', 'text/plain'),
    post(GEN, { directory: '' }),
    post(GEN, { directory: 5 }),
    post(GEN, { directory: [] }),
    post(GEN, { directory: null }),
    post(GEN, { directory: '   ' }),
    post(GEN, { directory: other }),
    post(GEN, { directory: dir }),
    post(GEN, { directory: dir, source: null }),
    post(GEN, { directory: dir, source: 'text' }),
    post(GEN, { directory: dir, source: {} }),
    post(GEN, { directory: dir, source: { kind: 'working-tree', scope: 'bad' } }),
    post(GEN, { directory: dir, source: { kind: 'working-tree', scope: 5 } }),
    post(GEN, { directory: dir, source: { kind: 'branch' } }),
    post(GEN, { directory: dir, source: { kind: 'commit', hash: 'bad' } }),
    post(GEN, { directory: dir, source: { kind: 'pr', number: 1 } }),
    post(GEN, { directory: dir, source: WT, force: 'yes' }),
    post(GEN, { directory: dir, source: WT, force: 1 }),
    post(GEN, { directory: dir, source: WT, model: 7 }),
    post(GEN, { directory: dir, source: WT, model: '' }),
    post(GEN, { directory: dir, source: WT, providerID: many(201) }),
    post(GEN, { directory: dir, source: WT, providerID: ['x'] }),
    post(GEN, { directory: dir, source: WT, modelID: '   ' }),
    post(GEN, { directory: dir, source: WT, language: 7 }),
    post(GEN, { directory: dir, source: WT, language: 'мова' }),
    post(GEN, { directory: dir, source: WT, language: 'uk-UA' }),
    post(`${GEN}/?unknown=1`, { directory: dir, source: WT }),
    post(GEN, { directory: dir, source: WT, extra: { nested: true } }),
    { method: 'PUT', path: GEN, body: { directory: dir, source: WT } },
    { method: 'DELETE', path: GEN, body: { directory: dir, source: WT } },
    { method: 'PATCH', path: GEN, body: { directory: dir, source: WT } },
    get(GEN),
  ], { repo: [] }),
  scene('walk-large-body', [
    raw('POST', GEN, `{"directory":"${dir}","pad":"${many(50 * 1024 * 1024 + 16)}"}`),
    post(GEN, { directory: dir, source: WT }),
  ], { repo: [] }),
  scene('walk-progress-cancel-validation', [
    get(`/api/walkthrough/progress`),
    get(`/api/walkthrough/progress?directory=`),
    get(`/api/walkthrough/progress?directory=%20%20`),
    get(queryGet('/api/walkthrough/progress', { directory: other, source: JSON.stringify(WT) })),
    get(queryGet('/api/walkthrough/progress', { directory: '/p/none', source: JSON.stringify(WT) })),
    get(`/api/walkthrough/progress?directory=a&directory=b`),
    get(queryGet('/api/walkthrough/progress', { directory: dir })),
    get(queryGet('/api/walkthrough/progress', { directory: dir, source: '{}' })),
    get(queryGet('/api/walkthrough/progress', { directory: dir, source: JSON.stringify({ kind: 'working-tree', scope: 'bad' }) })),
    get(queryGet('/api/walkthrough/progress', { directory: dir, source: JSON.stringify({ kind: 'working-tree', scope: 5 }) })),
    get(queryGet('/api/walkthrough/progress', { directory: dir, source: JSON.stringify({ kind: 'branch' }) })),
    get(queryGet('/api/walkthrough/progress', { directory: dir, source: JSON.stringify({ kind: 'commit', hash: 'bad' }) })),
    get(queryGet('/api/walkthrough/progress', { directory: dir, source: JSON.stringify({ kind: 'pr', number: 1 }) })),
    get(`${PROGRESS}/?directory=${encodeURIComponent(dir)}&source=${q(WT)}&unknown=1`),
    { method: 'HEAD', path: progressGet() },
    send('PUT', PROGRESS, { directory: dir, source: WT }),
    post(CANCEL),
    raw('POST', CANCEL, 'null'),
    raw('POST', CANCEL, '[]'),
    raw('POST', CANCEL, '{'),
    post(CANCEL, { directory: '' }),
    post(CANCEL, { directory: 5 }),
    post(CANCEL, { directory: '   ' }),
    post(CANCEL, { directory: other, source: WT }),
    post(CANCEL, { directory: dir }),
    post(CANCEL, { directory: dir, source: null }),
    post(CANCEL, { directory: dir, source: { kind: 'working-tree', scope: 'bad' } }),
    post(CANCEL, { directory: dir, source: WT }),
    post(CANCEL, { directory: dir, source: STAGED }),
    post(CANCEL, { directory: dir, source: { kind: 'pr', number: 1 } }),
    post(`${CANCEL}/?unknown=1`, { directory: dir, source: WT }),
    get(CANCEL),
    { method: 'HEAD', path: CANCEL },
  ], { repo: [] }),
  scene('walk-roles-read', roles.flatMap((as) => [
    get(queryGet(`/api/walkthrough`, withCtx({ directory: dir, source: prSrc })), { as }),
    get(queryGet('/api/walkthrough/progress', withCtx({ directory: dir, source: prSrc })), { as }),
    get(prDiffGet(withCtx({ directory: dir, source: prSrc })), { as }),
  ]), { repo: [] }),
  scene('walk-roles-write', roles.flatMap((as) => [
    post(GEN, { directory: dir, source: { kind: 'pr', number: 22 }, ...JSON.parse(prSrc) }, { as }),
    post(CANCEL, { directory: dir, source: { kind: 'pr', number: 22 }, ...JSON.parse(prSrc) }, { as }),
    get(prFileGet(withCtx({ directory: dir, source: prSrc, path: 'src/app.ts' })), { as }),
  ]), { repo: [] }),
  scene('walk-pr-diff-refusals', [
    get('/api/walkthrough/pr-diff'),
    get(prDiffGet({ directory: '   ' })),
    get(prDiffGet({ directory: dir })),
    get(prDiffGet({ directory: dir, source: '{' })),
    get(prDiffGet({ directory: dir, source: JSON.stringify({ kind: 'branch', baseRef: 'main', headRef: 'feature' }) })),
    get(prDiffGet({ directory: dir, source: JSON.stringify({ kind: 'pr', number: 0 }) })),
    get(prDiffGet({ directory: dir, source: JSON.stringify({ kind: 'pr', number: -1 }) })),
    get(prDiffGet({ directory: dir, source: JSON.stringify({ kind: 'pr', number: 2.5 }) })),
    get(prDiffGet({ directory: dir, source: JSON.stringify({ kind: 'pr', number: null }) })),
    get(prDiffGet({ directory: dir, source: JSON.stringify({ kind: 'pr', number: '22' }) })),
    get(prDiffGet({ directory: dir, source: JSON.stringify({ kind: 'pr', number: true }) })),
    get(prDiffGet({ directory: dir, source: JSON.stringify({ kind: 'pr', number: 22, sourceRepo: { owner: '../bad', repo: 'app' } }) })),
    get(prDiffGet({ directory: dir, source: JSON.stringify({ kind: 'pr', number: 22, sourceRepo: { owner: 'acme' } }) })),
    get(prDiffGet({ directory: dir, source: JSON.stringify({ kind: 'pr', number: 22, sourceRepo: { owner: '', repo: 'app' } }) })),
    get(prDiffGet({ directory: dir, source: JSON.stringify({ kind: 'pr', number: 22, revision: 'abc' }) })),
    get(prDiffGet({ directory: dir, source: JSON.stringify({ kind: 'pr', number: 22, revision: 'C'.repeat(40) }) })),
    get(prDiffGet({ directory: dir, source: JSON.stringify({ kind: 'pr', number: 22, revision: 7 }) })),
    get(prDiffGet(noCtx(prBase, ['repositoryId']))),
    get(prDiffGet(noCtx(prBase, ['provider']))),
    get(prDiffGet(noCtx(prBase, ['instance']))),
    get(prDiffGet(noCtx(prBase, ['accountId']))),
    get(prDiffGet(noCtx(prBase, ['primaryRemote']))),
    get(prDiffGet(noCtx(prBase, ['bindingRevision']))),
    get(prDiffGet(withCtx(prBase, { bindingRevision: 'abc' }))),
    get(prDiffGet(withCtx(prBase, { bindingRevision: '-1' }))),
    get(prDiffGet(withCtx(prBase, { bindingRevision: '1.5' }))),
    get(prDiffGet(withCtx(prBase, { provider: 'bad provider' }))),
    get(prDiffGet(withCtx(prBase, { provider: 'nope' }))),
    get(prDiffGet(withCtx(prBase, { directory: '/p/none' }))),
    get(`${WALK}/pr-diff/?${new URLSearchParams(withCtx(prBase))}`),
    { method: 'HEAD', path: prDiffGet(withCtx(prBase)) },
    send('POST', `${WALK}/pr-diff`, withCtx(prBase)),
  ], { repo: [] }),
  scene('walk-pr-file-refusals', [
    get('/api/walkthrough/pr-file'),
    get(prFileGet({ directory: '   ' })),
    get(prFileGet({ directory: dir })),
    get(prFileGet({ directory: dir, source: '{' })),
    get(prFileGet({ directory: dir, source: JSON.stringify({ kind: 'branch', baseRef: 'main', headRef: 'feature' }) })),
    get(prFileGet({ directory: dir, source: JSON.stringify({ kind: 'pr', number: 0 }), path: 'a.ts' })),
    get(prFileGet({ directory: dir, source: prSrc })),
    get(prFileGet({ directory: dir, source: prSrc, path: '   ' })),
    get(prFileGet({ directory: dir, source: prSrc, path: 'a.ts' })),
    get(prFileGet({ directory: dir, source: prSrc, path: 'src/app.ts' })),
    get(prFileGet(noCtx({ ...prBase, path: 'a.ts' }, ['repositoryId']))),
    get(prFileGet(noCtx({ ...prBase, path: 'a.ts' }, ['provider']))),
    get(prFileGet(noCtx({ ...prBase, path: 'a.ts' }, ['instance']))),
    get(prFileGet(noCtx({ ...prBase, path: 'a.ts' }, ['accountId']))),
    get(prFileGet(noCtx({ ...prBase, path: 'a.ts' }, ['primaryRemote']))),
    get(prFileGet(noCtx({ ...prBase, path: 'a.ts' }, ['bindingRevision']))),
    get(prFileGet(withCtx({ ...prBase, path: 'a.ts' }, { bindingRevision: 'nope' }))),
    get(prFileGet(withCtx({ ...prBase, path: 'a.ts' }, { provider: 'bad provider' }))),
    get(prFileGet(withCtx({ ...prBase, path: 'a.ts' }, { provider: 'nope' }))),
    get(prFileGet(withCtx({ ...prBase, path: 'a.ts' }, { directory: '/p/none' }))),
    get(prFileGet(withCtx({ directory: dir, source: prSrc, path: 'src/app file.ts', previousPath: 'old/src/app file.ts', status: 'R', binary: 'true' }))),
    get(prFileGet(withCtx({ directory: dir, source: prSrc, path: 'a.ts', status: '???', binary: 'yes' }))),
    get(prFileGet(withCtx({ directory: dir, source: JSON.stringify({ kind: 'pr', number: 22, sourceRepo: { owner: '../bad', repo: 'app' } }), path: 'a.ts' }))),
    get(`${WALK}/pr-file/?${new URLSearchParams(withCtx({ directory: dir, source: prSrc, path: 'a.ts' }))}`),
    { method: 'HEAD', path: prFileGet(withCtx({ directory: dir, source: prSrc, path: 'a.ts' })) },
    { method: 'PUT', path: `${WALK}/pr-file`, body: withCtx({ directory: dir, source: prSrc, path: 'a.ts' }) },
  ], { repo: [] }),
);

function headOr(path: string): Ask { return { method: 'HEAD', path }; }
