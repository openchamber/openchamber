// Plugins: config entries, plugin directories and files, registry lookups and switches.
import type { Json } from '../model.ts';
import { del, get, patch, post, put, type Scene, type Step } from './scenes.ts';

const home = 'home/.config/opencode';
const at = '?directory=%2Fp%2Fproject';
const enc = (prefix: string, value: string) => Buffer.from(`${prefix}:${value}`).toString('base64url');
const entryId = (scope: string, spec: string) => enc('config', `${scope}:${spec}`);
const fileId = (scope: string, name: string) => enc('file', `${scope}:${name}`);
const path = (scope: string, name: string) => `/api/config/plugins/file/${fileId(scope, name)}`;
const entry = (scope: string, spec: string) => `/api/config/plugins/entry/${entryId(scope, spec)}`;
const config = {
  plugin: ['legacy-a', ['legacy-b', { k: 1 }], { package: 'legacy-c', options: { x: 1 } }, 7, null, '', ['', {}], { spec: 'legacy-spec', options: { y: 2 } }, { package: '  spaced  ' }],
  plugins: ['npm-a@1.0.0', ['npm-b', { keep: true }], { package: '@scope/npm-c@2.0.0', options: { a: 1 } }, 'github:owner/repo', 'git+https://git.invalid/owner/repo.git',
    './user-local.ts', './missing-local.ts', '../missing-up.ts', '*', '-excluded', 'opencode.foo', 'not a valid spec!'],
};
const projectConfig = { plugin: ['project-legacy'], plugins: ['project-plugin', './local-plugin.ts', 'github:owner/project'] };
const pluginFiles = {
  [`${home}/opencode.json`]: JSON.stringify(config, null, 2),
  'project/opencode.json': JSON.stringify(projectConfig, null, 2),
  [`${home}/user-local.ts`]: 'export default 1\n', 'project/local-plugin.ts': 'export default 2\n', 'project/real.js': 'export default 3\n', 'project/pdir/index.js': 'export default 4\n',
  [`${home}/plugins/good.js`]: 'export default 5\n', [`${home}/plugins/other.mjs`]: 'export default 6\n', [`${home}/plugins/folder/index.js`]: 'export default 7\n',
  [`${home}/plugins/link.js`]: '-> /p/project/real.js', [`${home}/plugins/linkdir`]: '-> /p/project/pdir', [`${home}/plugins/broken.js`]: '-> /p/none',
  [`${home}/plugins/.hidden.js`]: 'hidden', [`${home}/plugins/bad.txt`]: 'text', [`${home}/plugins/a..b.js`]: 'dots', [`${home}/plugins/Upper.JS`]: 'upper',
  [`${home}/plugin/legacy.js`]: 'export default 8\n', [`${home}/plugin/legacyDir/index.js`]: 'export default 9\n',
  'project/.opencode/plugins/proj.ts': 'export default 10\n', 'project/.opencode/plugin/proj-old.js': 'export default 11\n', 'project/.opencode/plugins/pkgdir/index.js': 'export default 12\n',
};
const oddBodies: Json[] = [{}, { spec: '' }, { spec: '   ' }, { spec: null }, { spec: 7 }, { spec: 'a\u0000b' }, { spec: 'bad spec!' }, { spec: 'https://example.invalid/a.js' },
  { spec: 'npm-trimmed', options: { k: 1 } }, { spec: 'npm-empty-opts', options: {} }, { spec: 'npm-array-opts', options: [1, 2] }, { spec: 'npm-str-opts', options: 'x' }, { spec: 'npm-null-opts', options: null },
  { spec: 'npm-proj', scope: 'project' }, { spec: 'npm-proj-at', scope: 'project', options: { p: 1 } }, { spec: 'npm-bad-scope', scope: 'global' }, { spec: 'npm-num-scope', scope: 7 },
  { spec: 'npm-spec-obj', options: { nested: { deep: [null] } } }, { spec: '*' }, { spec: '-x' }, { spec: 'opencode.foo' }, { spec: 'github:owner/repo' }, { spec: 'git+https://git.invalid/o/r.git' },
  { spec: '../relative-plugin.ts' }, { spec: '@scope/npm@1.0.0' }, { spec: 'npm with space' }, { spec: 'npm/тест' }, { spec: 'npm%2Fencoded' }, { spec: 'xo'.repeat(120) },
  { spec: 'github:own/er', options: { unicode: 'значення', nested: [{ a: 1 }] } }];
const raws: [string, string?][] = [['', undefined], ['{', undefined], ['null', undefined], ['[]', undefined], ['"x"', undefined], ['1', undefined], ['{}', 'text/plain'], ['{"spec":"x"}', 'application/json; charset=utf-8'], ['\ufeff{"spec":"bom"}', undefined]];
const broken = (target: string, methods: ('POST' | 'PATCH' | 'DELETE')[]): Step[] => methods.flatMap((method) => [1, 2, 3, 5, 7, 8].map((i): Step => {
  const [raw, type] = raws[i] as [string, string?];
  return { method, target, raw, ...(type ? { headers: { 'content-type': type } } : {}) };
}));

export const plugins = (): Scene[] => [
  { id: 'plugins read and ids', files: pluginFiles, steps: [
    ...['/api/config/plugins', '/api/config/plugins' + at, '/api/config/machine-plugins', '/api/config/machine-plugins' + at].flatMap((target) => [get(target), get(target, { who: 'hub' }), get(target, { who: 'device' }), get(target, { who: 'none' })]),
    ...['npm-a@1.0.0', 'npm-b', '@scope/npm-c@2.0.0', 'local-plugin.ts', 'github:owner/repo', '*', 'legacy-a', 'none'].flatMap((spec) => [get(entry('user', spec)), get(entry('user', spec), { who: 'hub' }), get(`/api/config/machine-plugins/entry/${entryId('user', spec)}`), get(`/api/config/machine-plugins/entry/${entryId('user', spec)}`, { who: 'hub' }), get(entry('project', spec) + at)]),
  ] },
  { id: 'plugins ids and files read', files: pluginFiles, steps: [
    get(entry('user', 'npm-a@1.0.0'), { headers: { 'x-opencode-directory': '%2Fp%2Fproject' } }), get(entry('user', 'npm-a@1.0.0') + at),
    get(`/api/config/plugins/entry/${fileId('user', 'good.js')}`), get(`/api/config/plugins/entry/${fileId('user', 'good.js')}`, { who: 'hub' }),
    get('/api/config/plugins/entry/not-base64!'), get('/api/config/plugins/entry/' + encodeURIComponent('a b')), get('/api/config/plugins/entry/' + encodeURIComponent('тест')), get('/api/config/plugins/entry/a%2Fb'),
    get('/api/config/plugins/entry/' + enc('config', 'badscope:x')), get('/api/config/plugins/entry/' + enc('config', 'user:')), get('/api/config/plugins/entry/' + enc('config', 'user:missing')), get('/api/config/plugins/entry/' + entryId('star', 'x')),
    get(path('user', 'good.js')), get(path('user', 'good.js'), { who: 'hub' }), get(path('user', 'none.js')), get(`/api/config/plugins/file/${entryId('user', 'npm-a@1.0.0')}`),
    get(`/api/config/machine-plugins/file/${fileId('user', 'good.js')}`), get(`/api/config/machine-plugins/file/${fileId('user', 'good.js')}`, { who: 'hub' }),
    get(path('user', 'link.js')), get(path('user', 'folder')), get('/api/config/plugins/file/bad!'),
  ] },
  { id: 'plugins registry lookup', files: pluginFiles, steps: [
    get('/api/config/plugins/registry'), get('/api/config/plugins/registry?refresh=true'),
    get('/api/config/plugins/registry?spec=' + encodeURIComponent('./local-plugin.ts')), get('/api/config/plugins/registry?spec=' + encodeURIComponent('./local-plugin.ts') + '&directory=%2Fp%2Fproject'),
    get('/api/config/plugins/registry?spec=' + encodeURIComponent('./missing-local.ts')), get('/api/config/plugins/registry?spec=' + encodeURIComponent('./user-local.ts') + '&directory=%2Fp%2Fproject'),
    get('/api/config/plugins/registry?spec=/p/project/local-plugin.ts'), get('/api/config/plugins/registry?spec=/p/none/x'), get('/api/config/plugins/registry?spec=' + encodeURIComponent('file:///p/project/local-plugin.ts')),
    get('/api/config/plugins/registry?specs=' + encodeURIComponent('./local-plugin.ts,./missing-local.ts,github:owner/repo,git+https://git.invalid/a/b.git,*, -x,opencode.foo,section/thing#ref,user@host.invalid:repo.git,git://github.invalid/o/r')),
    get('/api/config/plugins/registry?spec=' + encodeURIComponent('@scope/pkg@')), get('/api/config/plugins/registry?spec=' + encodeURIComponent('x@')),
    get('/api/config/plugins/registry?spec=' + encodeURIComponent('@bad')), get('/api/config/plugins/registry?spec=' + encodeURIComponent('@scope/')), get('/api/config/plugins/registry?spec=' + encodeURIComponent('@scope/pkg@1.2.3')),
    get('/api/config/plugins/registry?spec=left-pad'), get('/api/config/plugins/registry?spec=left-pad@1.2.3'), get('/api/config/plugins/registry?spec=' + encodeURIComponent('left-pad@^1.0.0')),
    get('/api/config/plugins/registry?spec=@scope/pkg'), get('/api/config/plugins/registry?spec=' + encodeURIComponent('й package')), get('/api/config/plugins/registry?spec=' + encodeURIComponent('npm%2Fspec')),
    get('/api/config/plugins/registry?spec=left-pad&spec=right-pad'), get('/api/config/plugins/registry?specs=,,,'),
    get('/api/config/plugins/registry?specs=' + encodeURIComponent('./a%20b') + '&refresh=true'), get('/api/config/plugins/registry?spec=./local-plugin.ts&refresh=1'),
    get('/api/config/plugins/registry?directory=%2Fp%2Fproject&spec=' + encodeURIComponent('./local-plugin.ts')), get('/api/config/plugins/registry?directory=%2Fp%2Fnone'),
    get('/api/config/plugins/registry?specs=' + Array.from({ length: 101 }, (_, i) => `n${i}`).join(',')),
    get('/api/config/plugins/registry?specs=' + Array.from({ length: 100 }, (_, i) => `./none${i}.js`).join(',')),
  ] },
  { id: 'plugins create bodies', steps: [
    ...oddBodies.map((body, i) => post('/api/config/plugins/entry' + (body && (body as { scope?: Json }).scope === 'project' && i === 14 ? at : ''), body)),
    post('/api/config/plugins/entry', { spec: 'creator-1', options: { a: 1 }, scope: 'user' }),
    post('/api/config/plugins/entry', { spec: 'creator-1', scope: 'user' }),
    post('/api/config/plugins/entry' + at, { spec: 'creator-proj', options: { deep: [1, null] }, scope: 'project' }),
    post('/api/config/plugins/entry', { spec: 'creator-proj', options: { x: 1 }, scope: 'project' }),
    get('/api/config/plugins', { who: 'hub' }), get('/api/config/plugins' + at, { who: 'hub' }),
    get(entry('user', 'creator-1')), get(entry('project', 'creator-proj') + at), get(entry('user', 'npm-trimmed')), get(entry('user', 'github:owner/repo')),
  ] },
  { id: 'plugins entry changes', files: pluginFiles, steps: [
    patch(entry('user', 'npm-b') + at, { options: { changed: true } }),
    patch(entry('user', 'npm-b') + at, { options: { changed: true } }, { who: 'hub' }),
    patch(entry('user', 'npm-b') + at, { spec: 'npm-b2' }, { who: 'hub' }),
    patch(entry('user', 'npm-a@1.0.0') + at, { spec: 'npm-renamed' }, { who: 'hub' }),
    get(entry('user', 'npm-renamed')), get(entry('user', 'npm-a@1.0.0')),
    patch(entry('user', 'npm-renamed') + at, { spec: '' }), patch(entry('user', 'npm-renamed') + at, { spec: 'bad spec!' }),
    patch(entry('user', 'npm-renamed') + at, { options: { k: 1 } }), patch(entry('user', 'npm-renamed') + at, { options: {} }), patch(entry('user', 'npm-renamed') + at, { options: null }),
    patch(entry('user', 'npm-renamed') + at, { options: 'text', spec: 'npm-renamed2' }), patch(entry('user', 'npm-renamed2') + at, { spec: 'npm-renamed2' }),
    patch(entry('project', 'project-plugin') + at, { options: { p: 1 } }), patch(entry('user', 'project-plugin') + at, { options: { p: 1 } }),
    patch(entry('user', 'local-plugin.ts') + at, { options: { l: 1 } }), patch(entry('user', 'missing') + at, { options: {} }),
    patch(entry('user', 'npm-renamed2'), {}, { who: 'hub' }), patch(entry('user', 'npm-renamed2'), { spec: '/p/project/local-plugin.ts' }, { who: 'hub' }),
    patch(entry('user', 'npm-renamed2'), { options: { after: true } }, { who: 'hub' }),
    patch(`/api/config/plugins/entry/${fileId('user', 'good.js')}`, { options: {} }), patch(`/api/config/plugins/entry/${enc('config', 'bad:slot:x')}`, { options: {} }),
    del(entry('user', 'legacy-a')), del(entry('user', 'npm-b')), del(entry('project', 'project-plugin') + at), del(entry('user', 'legacy-a')), del(entry('user', 'none')),
    del(entry('user', 'legacy-c')), del(entry('user', 'legacy-b')), del(entry('user', 'spaced')), del(entry('user', 'npm-renamed2')), del(`/api/config/plugins/entry/${fileId('user', 'good.js')}`),
    get('/api/config/plugins'),
  ] },
  { id: 'plugins switches', files: pluginFiles, steps: [
    get('/api/config/plugins'), get('/api/config/machine-plugins'),
    put(entry('user', 'npm-a@1.0.0') + '/enabled', { enabled: true }), put(entry('user', 'npm-a@1.0.0') + '/enabled', { enabled: false }),
    get('/api/config/plugins'), get(entry('user', 'npm-a@1.0.0')), get(entry('user', 'npm-a@1.0.0'), { who: 'hub' }),
    put(entry('user', 'npm-a@1.0.0') + '/enabled', { enabled: false }), put(entry('user', 'npm-a@1.0.0') + '/enabled', { enabled: true }), get('/api/config/plugins'),
    put(entry('user', 'npm-a@1.0.0') + '/enabled', {}), put(entry('user', 'npm-a@1.0.0') + '/enabled', { enabled: 'true' }), put(entry('user', 'npm-a@1.0.0') + '/enabled', { enabled: 1 }), put(entry('user', 'npm-a@1.0.0') + '/enabled', { enabled: null }),
    put(entry('user', 'npm-a@1.0.0') + '/enabled', { enabled: true }), put(entry('user', 'none') + '/enabled', { enabled: false }),
    put(entry('user', '*') + '/enabled', { enabled: false }), put(entry('user', 'npm-b') + '/enabled', { enabled: false }, { who: 'hub' }),
    put(`/api/config/plugins/entry/${fileId('user', 'good.js')}/enabled`, { enabled: false }),
    put(`/api/config/plugins/file/${fileId('user', 'good.js')}/enabled`, { enabled: false }), get('/api/config/plugins'),
    put(`/api/config/plugins/file/${fileId('user', 'good.js')}/enabled`, { enabled: true }),
    put(`/api/config/plugins/file/${enc('package', 'user:folder')}/enabled`, { enabled: false }),
    put(`/api/config/plugins/file/${enc('legacy', 'user:legacy.js')}/enabled`, { enabled: false }),
    put(`/api/config/plugins/file/${enc('legacyPackage', 'user:legacyDir')}/enabled`, { enabled: false }),
    put(`/api/config/plugins/file/${enc('package', 'user:missing')}/enabled`, { enabled: false }),
    put(`/api/config/plugins/file/${enc('legacy', 'user:nofile.js')}/enabled`, { enabled: false }),
    put(`/api/config/plugins/file/${enc('file', 'user:missing.js')}/enabled`, { enabled: false }),
    put(`/api/config/plugins/file/${entryId('user', 'npm-a@1.0.0')}/enabled`, { enabled: false }),
    put(`/api/config/plugins/file/${fileId('user', 'good.js')}/enabled`, {}), put(`/api/config/plugins/file/${fileId('user', 'good.js')}/enabled`, { enabled: 'no' }),
    get('/api/config/plugins'),
  ] },
  { id: 'plugins switches overridden', files: { ...pluginFiles, [`${home}/opencode.json`]: JSON.stringify({ ...config, policies: [
    { action: 'integration.use', resource: 'plugin:npm-a', effect: 'allow' },
    { action: 'plugin.use', resource: `/p/home/.config/opencode/plugins/good.js`, effect: 'allow' },
    { action: 'integration.use', resource: 'plugin:other', effect: 'deny' },
  ] }, null, 2) }, steps: [
    get('/api/config/plugins'), get(entry('user', 'npm-a@1.0.0')), get(entry('user', 'npm-b')),
    put(entry('user', 'npm-a@1.0.0') + '/enabled', { enabled: false }), put(entry('user', 'npm-a@1.0.0') + '/enabled', { enabled: true }),
    put(entry('user', 'npm-b') + '/enabled', { enabled: false }),
    put(`/api/config/plugins/file/${fileId('user', 'good.js')}/enabled`, { enabled: false }),
    put(`/api/config/plugins/file/${fileId('user', 'other.mjs')}/enabled`, { enabled: false }),
  ] },
  { id: 'plugins over an unreadable config', files: { ...pluginFiles, [`${home}/opencode.json`]: '{ not json' }, steps: [
    get('/api/config/plugins'), get('/api/config/machine-plugins'), get('/api/config/plugins/registry?spec=' + encodeURIComponent('./local-plugin.ts')),
    get(entry('user', 'npm-a@1.0.0')), put(entry('user', 'npm-a@1.0.0') + '/enabled', { enabled: false }),
    post('/api/config/plugins/entry', { spec: 'fresh' }), del(entry('user', 'npm-a@1.0.0')),
  ] },
  { id: 'plugins files read and write', files: pluginFiles, steps: [
    get('/api/config/plugins'), get('/api/config/plugins' + at), get(path('user', 'good.js')), get(path('user', 'other.mjs')), get(path('user', 'link.js')), get(path('user', 'link.js') + at),
    post('/api/config/plugins/file', { fileName: 'new.js', content: 'export default 7\n', scope: 'user' }), get(path('user', 'new.js')),
    post('/api/config/plugins/file', { fileName: 'new.js', content: 'again', scope: 'user' }),
    post('/api/config/plugins/file' + at, { fileName: 'proj.js', content: 'export default 8\n', scope: 'project' }), get('/api/config/plugins' + at), get('/api/config/plugins'),
    post('/api/config/plugins/file', { fileName: 'proj.js', content: 'x', scope: 'project' }),
    ...['', null, '.hidden.js', 'a..b.js', 'a/b.js', 'a\\b.js', 'bad name.js', 'x.txt', 'Upper.JS', 7, {}].map((fileName) => post('/api/config/plugins/file', { fileName, content: 'x' } as Json)),
    post('/api/config/plugins/file', { fileName: 'ok.ts', content: 'x' }), post('/api/config/plugins/file', { fileName: 'ok.mjs' }), post('/api/config/plugins/file', { fileName: 'ok.cjs', content: 7 }),
    put(path('user', 'new.js'), { content: 'export default 9\n' }), get(path('user', 'new.js')), put(path('user', 'new.js'), {}), get(path('user', 'new.js')),
    put(path('user', 'new.js'), { content: 5 }), put(path('user', 'none.js'), { content: 'x' }), put(`/api/config/plugins/file/${entryId('user', 'npm-a@1.0.0')}`, { content: 'x' }),
    put('/api/config/plugins/file/bad!', { content: 'x' }), put(path('user', 'new.js'), { content: null }), get(path('user', 'new.js')),
    del(path('user', 'new.js')), get(path('user', 'new.js')), del(path('user', 'new.js')), del(`/api/config/plugins/file/${entryId('user', 'npm-a@1.0.0')}`), del('/api/config/plugins/file/bad!'),
    del(`/api/config/plugins/file/${enc('package', 'user:folder')}`), del(`/api/config/plugins/file/${enc('legacy', 'user:legacy.js')}`),
    del(path('project', 'proj.js') + at), get('/api/config/plugins' + at), get('/api/config/plugins'),
  ] },
  { id: 'plugins legacy array migration', files: { [`${home}/opencode.json`]: JSON.stringify({ plugin: ['old-a', ['old-b', { has: 'options' }], { package: 'old-c', options: { z: 1 } }, 7, null, '', ['', {}], { spec: 'old-spec', options: { q: 1 } }, { package: '  old-spaced  ' }], other: 1 }, null, 2) }, steps: [
    get('/api/config/plugins'), get(entry('user', 'old-a')), get(entry('user', 'old-b')), get(entry('user', 'old-spaced')),
    post('/api/config/plugins/entry', { spec: 'modern', options: { m: 1 } }), get('/api/config/plugins'), get(entry('user', 'old-a')), get(entry('user', 'modern')),
    patch(entry('user', 'old-b'), { options: { changed: true } }), del(entry('user', 'old-a')), del(entry('user', 'old-b')), del(entry('user', 'old-c')), del(entry('user', 'old-spec')), del(entry('user', 'old-spaced')), del(entry('user', 'modern')),
    get('/api/config/plugins'),
  ] },
  { id: 'plugins jsonc config', files: { [`${home}/opencode.jsonc`]: `{\n  // comment\n  "plugins": ["jsonc-one", ["jsonc-two", { "k": 1, },],],\n  "other": true, /* block */\n}\n` }, steps: [
    get('/api/config/plugins'), get('/api/config/machine-plugins'), get(entry('user', 'jsonc-one')), get(entry('user', 'jsonc-two')),
    patch(entry('user', 'jsonc-two'), { options: { changed: true } }), post('/api/config/plugins/entry', { spec: 'jsonc-three', options: { n: 1 } }),
    get('/api/config/plugins'), del(entry('user', 'jsonc-one')), del(entry('user', 'jsonc-three')), get('/api/config/plugins'),
  ] },
  ...['{', '[]', 'null', '""', '{"plugin":5}', '{"plugins":"x"}', '{"plugins":[null,1,"",["ok",5],{"package":5}]}', '{"plugins":[["tuple-only"]]}'].map((text): Scene => ({
    id: `plugins over a strange file ${text}`, files: { [`${home}/opencode.json`]: text },
    steps: [get('/api/config/plugins'), get('/api/config/machine-plugins'), get('/api/config/plugins/registry?spec=' + encodeURIComponent('./x.js')),
      post('/api/config/plugins/entry', { spec: 'made' }), post('/api/config/plugins/file', { fileName: 'made.js', content: '1' }), del(entry('user', 'made'))],
  })),
  { id: 'plugins raw bodies entry', steps: broken('/api/config/plugins/entry', ['POST']) },
  { id: 'plugins raw bodies entry id', steps: broken(entry('user', 'raw'), ['PATCH', 'DELETE']) },
  { id: 'plugins raw bodies file', steps: broken('/api/config/plugins/file', ['POST']) },
  { id: 'plugins raw bodies file id', steps: broken(path('user', 'raw.js'), ['PUT', 'DELETE']) },
];
