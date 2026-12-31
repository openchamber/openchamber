import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { format } from 'node:util';

const [candidate, reference] = process.argv.slice(2).map(dir => path.resolve(dir));
const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'settings-check-'));
const code = (name, message) => Object.assign(new Error(message ?? name), { code: name });
const quiet = async run => {
  const lines = [];
  const saved = { log: console.log, warn: console.warn, error: console.error };
  for (const level of Object.keys(saved)) console[level] = (...args) => { lines.push(`${level} ${format(...args.map(arg => arg instanceof Error ? arg.message : arg))}`); };
  try { return [await run(), lines]; } finally { Object.assign(console, saved); }
};
const attempt = async run => {
  try { return { value: await run() }; } catch (error) { return { error: `${error.constructor.name}: ${error.message}` }; }
};

async function load(server) {
  const names = ['settings-normalization-runtime', 'settings-helpers', 'settings-runtime', 'provider-appearance-settings', 'model-visibility'];
  const modules = await Promise.all(names.map(name => import(pathToFileURL(path.join(server, `lib/settings/${name}.js`)))));
  return Object.assign({}, ...modules, await import(pathToFileURL(path.join(server, 'lib/tunnels/types.js'))));
}

function compose(api, root, { fsPromises = fs, platform = 'linux', calls = [] } = {}) {
  const normalization = api.createSettingsNormalizationRuntime({
    os: { homedir: () => '/home/someone' }, path: platform === 'win32' ? path.win32 : path, processLike: { platform },
    tunnelBootstrapTtlDefaultMs: 1800000, tunnelBootstrapTtlMinMs: 60000, tunnelBootstrapTtlMaxMs: 86400000,
    tunnelSessionTtlDefaultMs: 28800000, tunnelSessionTtlMinMs: 300000, tunnelSessionTtlMaxMs: 2592000000,
  });
  const helpers = api.createSettingsHelpers({ ...normalization, normalizeTunnelProvider: api.normalizeTunnelProvider,
    normalizeTunnelMode: api.normalizeTunnelMode, normalizeOptionalPath: api.normalizeOptionalPath });
  const record = name => async (...args) => { calls.push([name, structuredClone(args)]); };
  const runtime = api.createSettingsRuntime({
    ...normalization, ...helpers, fsPromises, path, crypto, SETTINGS_FILE_PATH: path.join(root, 'settings.json'),
    resolveDirectoryCandidate: value => path.resolve(value), chatRoots: [path.join(root, 'chats')],
    ...Object.fromEntries(['syncManagedRemoteTunnelConfigWithPresets', 'upsertManagedRemoteTunnelToken', 'onManagedPluginSettingsChanged',
      'onMessageSearchEnabledChanged', 'onPermissionDefaultModeChanged', 'onLastDirectoryChanged', 'onOutboundProxyChanged', 'onProjectsChanged'].map(name => [name, record(name)])),
  });
  return { normalization, helpers, runtime, calls };
}

let seed = 20261231;
const random = size => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * size); };
const pick = list => list[random(list.length)];
const scalars = [true, false, null, undefined, 0, -0, -3, 0.4, 1, 2.5, 7, 64, 200, 1e6, 1e21, Number.NaN, Infinity, '', ' ', 'x', ' padded  text ', 'default', 'dark', 'auto', 'right', 'left',
  'steer', 'immediate', 'queue', 'live', 'time', 'custom', 'provider/model', ' provider/model ', 'a b/c', '~', '~/work', '"~/quoted"', '/srv//app/', 'c:/Users/x', 'https://Tunnel.Example.com:8443/x',
  'host.example', 'bad host', '#FFF', '#12345g', 'fish', ' ZSH ', 'full', 'canary', '2.0.0', '\ud800lone', '\u041f\u0440\u0438\u0432\u0456\u0442', 'x'.repeat(2000), 'http://127.0.0.1:8080', 'ssh-host', '15.5'];
const record = () => ({ id: pick(['a', ' b ', '', 5]), name: pick([' n ', '', null]), label: pick(['L', '', 7]), type: pick(['command', 'skill', 'other']), path: pick(['/srv/a', '/srv/b', '~/c', '', 9]),
  providerID: pick(['p', ' q ', '']), modelID: pick(['m', 'n ', 3]), hostname: pick(['h.example', 'https://H.example/p', 'bad host', '']), source: pick(['custom', 'auto', 'git', '']), mime: pick(['image/png', '']), updatedAt: pick([1700000000000, 1.5, -1, 'x']),
  title: 'T', message: pick(['M', 1]), icon: pick(['star', null]), prompt: 'P', kind: pick(['builtin', 'custom']), color: pick([' red ', '']), iconBackground: pick(['#ABC', '#abcd', null, 'red']), iconImage: pick([null, { mime: 'image/png', updatedAt: 12.6, source: 'auto' }, { mime: '', updatedAt: 1, source: 'custom' }]),
  labelSource: pick(['manual', 'auto', 'x']), defaultModel: pick(['a/b', 'ab']), defaultVariant: 'high', addedAt: pick([1, -1, 'x']), lastOpenedAt: pick([2, NaN]), sidebarCollapsed: pick([true, 'x']), subpath: pick(['s', '']), gitIdentityId: pick([' g ', '']),
  enabled: true, hours: pick([4, 0, 400]), sessions: pick([{ one: true, two: 'ask', three: 'nope' }, [], null]), revision: pick([3, -1, 1.5]), customGroups: pick([[], [{ id: 'g', label: 'G', models: ['m', 1], order: 2 }, { id: 1 }], null]), modelAssignments: pick([{}, { m: 'g', n: 4 }, null]), renamedGroups: pick([{ g: 'y'.repeat(300) }, 'x']) });
const value = depth => {
  const kind = random(depth > 2 ? 1 : 4);
  if (kind < 2) return pick(scalars);
  if (kind === 2) return Array.from({ length: random(5) }, () => pick([() => value(depth + 1), record, () => pick(scalars)])());
  return pick([record(), Object.fromEntries(Array.from({ length: random(4) }, () => [pick(['p', ' q ', '', '12', 'three']), value(depth + 1)]))]);
};

async function checkValues(ours, theirs) {
  const { fields } = JSON.parse(await fs.readFile(path.join(reference, 'lib/settings/settings-registry.json'), 'utf8'));
  const keys = [...Object.keys(fields), 'queueModeEnabled', 'unknownKey'].filter(key => key !== 'nodeAgentSlots');
  let compared = 0;
  const same = async (label, run, input) => {
    const results = await Promise.all([ours, theirs].map(side => attempt(() => run(side, structuredClone(input)))));
    assert.deepStrictEqual(results[0], results[1], `${label} ${JSON.stringify(input)?.slice(0, 900)}`);
    const orders = results.map(result => JSON.stringify(result.value));
    assert.equal(orders[0], orders[1], `${label} key order`);
    compared++;
  };
  for (const platform of ['linux', 'win32']) {
    const sides = [ours, theirs].map(api => compose(api, scratch, { platform }));
    const on = (name, method) => (api, input) => sides[api === ours ? 0 : 1][name][method](...input);
    for (const key of keys) for (const scalar of scalars) await same(key, on('helpers', 'sanitizeSettingsUpdate'), [{ [key]: scalar }]);
    for (let round = 0; round < 6000; round++) {
      const document = () => Object.fromEntries(Array.from({ length: random(24) }, () => [pick(keys), value(0)]));
      const current = document();
      await same('sanitize', on('helpers', 'sanitizeSettingsUpdate'), [current]);
      if (round % 3) continue;
      await same('merge', on('helpers', 'mergePersistedSettings'), [current, document(), pick([undefined, { removedProjectIds: ['a'], projectAdditions: {}, projectRemovals: {} }])]);
      await same('response', on('helpers', 'formatSettingsResponse'), [current]);
      await same('paths', on('normalization', 'normalizeSettingsPaths'), [current]);
    }
    for (const method of Object.keys(sides[0].normalization)) {
      if (method === 'refreshCanonicalPaths') continue;
      for (const scalar of [...scalars, ...Array.from({ length: 200 }, () => value(0))]) await same(method, on('normalization', method), [scalar, method === 'sanitizeModelRefs' ? 3 : undefined]);
    }
    for (const method of ['normalizePwaAppName', 'normalizePwaOrientation', 'normalizeMobileKeyboardMode']) {
      for (const scalar of scalars) for (const fallback of [undefined, null, 'kept']) await same(method, on('helpers', method), [scalar, fallback]);
    }
  }
  for (const method of ['sanitizeCustomProviderIcons', 'sanitizeCustomProviderLogos', 'isMessageSearchEnabled']) {
    for (const input of [undefined, null, [], {}, 'x', { a: 'cloud', b: 'bad', ' c ': 'ai' }, { a: { mime: 'image/png', updatedAt: 5, more: 1 }, b: { mime: 'x', updatedAt: 5 } }, { messageSearchEnabled: false },
      Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`p${i}`, 'code']))]) await same(method, (api, args) => api[method](...args), [input]);
  }
  return compared;
}

const pid = new RegExp(`tmp-${process.pid}-\\d+-[0-9a-f-]+`, 'g');
const tidy = (text, root) => text.replaceAll(root, '<root>').replace(pid, 'tmp').replace(/\b1[789]\d{11}\b/g, '1').replace(/damaged-[\dTZ-]+/g, 'damaged');
async function dump(root) {
  const out = {};
  for (const entry of (await fs.readdir(root, { recursive: true, withFileTypes: true })).sort((a, b) => path.join(a.parentPath, a.name) < path.join(b.parentPath, b.name) ? -1 : 1)) {
    const file = path.join(entry.parentPath, entry.name);
    const name = tidy(path.relative(root, file), root);
    if (entry.isSymbolicLink()) out[name] = `-> ${tidy(await fs.readlink(file), root)}`;
    else if (entry.isFile()) out[name] = `${((await fs.stat(file)).mode & 0o777).toString(8)} ${tidy(await fs.readFile(file, 'utf8'), root)}`;
    else out[name] = 'folder';
  }
  return out;
}
const legacyId = 'legacy-project';
const sha = text => crypto.createHash('sha1').update(text).digest('hex');
async function legacyProfile(root) {
  for (const dir of ['work/app/scripts', 'work/other', 'chats/one', `projects/${legacyId}/plans`, 'project-icons']) await fs.mkdir(path.join(root, dir), { recursive: true });
  await fs.writeFile(path.join(root, 'work/app/scripts/setup.sh'), '');
  await fs.writeFile(path.join(root, 'project-icons', `project-${sha(legacyId)}.png`), 'icon');
  await fs.writeFile(path.join(root, `projects/${legacyId}.json`), JSON.stringify({ projectNotes: 'kept', projectTodos: [{ id: 't1' }, { id: 't1', again: 1 }, null], 'setup-worktree': ['bun i', ' ', 'bun i'], unknownField: { deep: [1] },
    projectPlanFiles: [{ id: 'p', path: path.join(root, `projects/${legacyId}/plans/a.md`) }, { path: '/elsewhere/b.md' }], projectActionsPrimaryId: ' ' }));
  await fs.writeFile(path.join(root, `projects/${legacyId}/plans/a.md`), 'plan');
  await fs.writeFile(path.join(root, `projects/${legacyId}/context.json`), JSON.stringify({ notes: 'n', todos: [{ id: 1 }] }));
  await fs.writeFile(path.join(root, 'projects/orphan-app.json'), JSON.stringify({ projectNotes: 'o', projectActions: [{ id: 'x', name: 'Run', command: '$ROOT_PROJECT_PATH/scripts/setup.sh' }] }));
  await fs.writeFile(path.join(root, 'projects/orphan-lost.json'), JSON.stringify({ projectTodos: [{ id: 'z' }] }));
  await fs.writeFile(path.join(root, 'projects/orphan-empty.json'), '{}');
  return { projects: [{ id: legacyId, path: path.join(root, 'work/app'), label: 'App', iconImage: { mime: 'image/png', updatedAt: 5, source: 'custom' } }, { id: 'two', path: path.join(root, 'work/other') }],
    activeProjectId: legacyId, collapsedProjects: ['two', 'gone'], approvedDirectories: ['/x'], themeId: 'solar', themeVariant: 'light', queueModeEnabled: false, savePastedImagesAsFiles: true,
    namedTunnelHostname: 'https://Old.example/x', namedTunnelToken: ' secret ', namedTunnelPresets: [{ id: 'n', name: 'N', hostname: 'n.example' }], namedTunnelPresetTokens: { n: ' t ' }, namedTunnelSelectedPresetId: ' n ',
    notificationTemplates: { completion: { title: '{agent_name} is ready', message: '{model_name} completed the task' }, error: { title: 'Tool error', message: '{last_message}' }, question: { title: 'Input needed', message: '{last_message}' },
      subtask: { title: '{agent_name} is ready', message: '{model_name} completed the task' } }, agentControlToolEnabled: false, gitChangesViewMode: 'tree', fontSize: 110, unknownKey: { keep: ['me'] }, anotherFuture: 7 };
}
const encode = document => document === String(document) ? document : JSON.stringify(document);
const files = (settings, preferences) => async root => {
  if (settings !== undefined) await fs.writeFile(path.join(root, 'settings.json'), encode(settings));
  if (preferences !== undefined) await fs.writeFile(path.join(root, 'preferences.json'), encode(preferences));
};
const now = 1700000000000;
const profile = { version: 1, fields: { lightThemeId: { value: 'paper', updatedAt: now }, themeId: { value: 'paper', updatedAt: now, surfaces: { desktop: { value: 'ink', updatedAt: now } } }, futureField: { value: { a: 1 }, updatedAt: now }, showReasoningTraces: { value: true, updatedAt: now } } };
const read = runtime => runtime.readSettingsFromDiskMigrated();
const saves = async runtime => [await attempt(() => read(runtime)), await attempt(() => runtime.persistSettings({ showReasoningTraces: false, uiFont: 'Inter' })), await attempt(() => runtime.persistSettings({ defaultModel: 'a/b', desktopLanAccessEnabled: true }, { surface: 'desktop', client: 'c' }))];
const failing = (operation, target, times = Infinity) => {
  let left = times;
  return { ...fs, async [operation](...args) {
    if (left > 0 && String(args[0]).includes(target)) { left--; throw code('ENOSPC', 'disk full'); }
    return fs[operation](...args);
  } };
};
const scenarios = {
  empty: [async () => {}, saves],
  legacy: [async root => files(await legacyProfile(root))(root), async (runtime, root) => [await read(runtime), await runtime.persistSettings({ uiFont: 'Inter' }), await read(runtime), await runtime.readSettingsFromDisk({ surface: 'mobile' }), root]],
  lastDirectory: [async root => { await fs.mkdir(path.join(root, 'work')); await files({ lastDirectory: path.join(root, 'work') })(root); }, saves],
  chatDirectory: [async root => { await fs.mkdir(path.join(root, 'chats/one'), { recursive: true }); await files({ lastDirectory: path.join(root, 'chats/one'), activeProjectId: 'gone' })(root); }, saves],
  unknown: [files({ zeta: { nested: [1, null] }, uiFont: 'Old', alpha: 'kept' }, profile), saves],
  truncatedSettings: [files('{"uiFont":"Ol', profile), saves],
  truncatedPreferences: [files({ uiFont: 'Old', zeta: 1 }, '{"version":1,"fields":{"uiFo'), saves],
  truncatedBoth: [files('{"a', '{"b'), saves],
  blankSettings: [files('\0\0\0', profile), async runtime => [...await saves(runtime), runtime.takeSetAsideSettingsFiles(), runtime.takeSetAsideSettingsFiles()]],
  blankPreferences: [files({ uiFont: 'Old' }, ''), saves],
  arraySettings: [files('[1,2]'), async runtime => [...await saves(runtime), await attempt(() => runtime.readSettingsFromDiskStrict())]],
  invalidValue: [files({ showReasoningTraces: 'yes' }, profile), saves],
  byteOrderMark: [files(`\uFEFF${JSON.stringify({ uiFont: 'Old' })}`), saves],
  linked: [async root => { await fs.mkdir(path.join(root, 'dotfiles')); await fs.writeFile(path.join(root, 'dotfiles/s.json'), '{"uiFont":"Old"}'); await fs.symlink('dotfiles/s.json', path.join(root, 'settings.json')); }, saves],
  surfaces: [files({}, profile), async runtime => [await runtime.persistSettings({ themeId: 'phone', lightThemeId: 'phone' }, { surface: 'mobile' }), ...await Promise.all([null, 'mobile', 'desktop'].map(surface => runtime.readSettingsFromDisk({ surface })))]],
  projects: [async root => { for (const name of ['a', 'b']) await fs.mkdir(path.join(root, name)); await files({})(root); }, async (runtime, root) => {
    const [a, b] = ['a', 'b'].map(name => ({ id: name, path: path.join(root, name), label: name }));
    const out = [await runtime.persistSettings({ projects: [a, b, { id: 'gone', path: path.join(root, 'gone') }], activeProjectId: 'nobody' })];
    const id = out[0].projects[0].id;
    out.push(await runtime.persistSettings({ removedProjectIds: [id] }), await runtime.persistSettings({ projects: [a], projectAdditions: {} }), await runtime.persistSettings({ projects: [] }));
    out.push(await runtime.registerSessionProject(async rows => rows[0] ?? { id: 'new', path: path.join(root, 'b') }));
    return out;
  }],
  tunnels: [files({}), async runtime => [await runtime.persistSettings({ managedRemoteTunnelPresets: [{ id: 'p', name: 'P', hostname: 'p.example' }] }), await runtime.persistSettings({ managedRemoteTunnelPresetTokens: { p: ' tok ', q: 'no' } })]],
  importProfile: [files({ uiFont: 'Old' }, profile), async runtime => {
    const { units, revision } = await runtime.readProfile();
    return [units, revision, await runtime.importProfile({ ...units, lightThemeId: { value: 'new', updatedAt: now + 5 } }, revision), await runtime.importProfile(units, 'stale')];
  }],
  updateInQueue: [files({ zeta: 1 }), async runtime => Promise.all(Array.from({ length: 6 }, (_, i) => runtime.persistResolvedSettings(current => ({ recentAgents: [...current.recentAgents ?? [], `a${i}`] }))))],
  external: [files({ uiFont: 'Old' }, profile), async (runtime, root) => {
    const seen = [];
    runtime.subscribeSettingsChanges(change => { seen.push(change); });
    const watch = runtime.watchSettingsFiles({ onChange: change => runtime.reconcileExternalSettings(change), pollMs: 60000 });
    await watch.check();
    const edit = async (name, change) => { const file = path.join(root, name); const doc = JSON.parse(await fs.readFile(file, 'utf8')); change(doc); await fs.writeFile(file, JSON.stringify(doc)); };
    await edit('settings.json', doc => { doc.lightThemeId = 'outside'; doc.uiFont = 'Outside'; doc.zeta = 2; doc.messageSearchEnabled = false; });
    await watch.check();
    const first = await runtime.persistSettings({ showDeletionDialog: false });
    await edit('preferences.json', doc => { doc.fields.darkThemeId = { value: 'night', updatedAt: now, surfaces: { web: { value: 'web-night', updatedAt: now } } }; doc.fields.useSystemTheme = { value: false, updatedAt: now }; doc.fields.themeVariant = { value: 'dark', updatedAt: now }; });
    const second = await runtime.persistSettings({ showDeletionDialog: true });
    await edit('settings.json', doc => { doc.themeId = 'legacy'; doc.useSystemTheme = false; doc.defaultModel = ''; });
    await watch.check(); await watch.check();
    watch.stop();
    return [seen, first, second, await read(runtime)];
  }],
  repairedPreferences: [files({ uiFont: 'Old' }, '{"bro'), async (runtime, root) => {
    const out = await saves(runtime);
    await files(undefined, profile)(root);
    return [...out, ...await saves(runtime)];
  }],
};
for (const [name, operation, target, times] of [['SettingsTemp', 'writeFile', 'settings.json.tmp'], ['PreferencesTemp', 'writeFile', 'preferences.json.tmp'], ['SettingsRename', 'rename', 'settings.json.tmp', 1], ['PreferencesRename', 'rename', 'preferences.json.tmp', 1], ['Open', 'open', 'settings.json.tmp', 1], ['Read', 'readFile', 'preferences.json', 1]]) {
  scenarios[`failed${name}`] = [files({ uiFont: 'Old', zeta: 1 }, profile), async runtime => [...await saves(runtime), await attempt(() => read(runtime))], () => failing(operation, target, times)];
}

async function run(api, name) {
  const root = path.join(scratch, name);
  await fs.mkdir(root);
  const [prepare, act, wrap] = scenarios[name];
  await prepare(root);
  const side = compose(api, root, { fsPromises: wrap?.() ?? fs });
  const [value, lines] = await quiet(() => attempt(() => act(side.runtime, root)));
  const text = input => JSON.parse(tidy(JSON.stringify(input, (_, item) => item === undefined ? '<undefined>' : item), root));
  const result = { value: text(value), calls: text(side.calls), lines: text(lines), files: await dump(root) };
  await fs.rm(root, { recursive: true });
  return result;
}

try {
  const [ours, theirs] = await Promise.all([load(candidate), load(reference)]);
  const compared = await checkValues(ours, theirs);
  const failures = [];
  for (const name of Object.keys(scenarios)) {
    const actual = await run(ours, name);
    const expected = await run(theirs, name);
    try { assert.deepStrictEqual(actual, expected); } catch (error) { failures.push(`${name}: ${error.message.slice(0, 2500)}`); }
  }
  assert.equal(failures.length, 0, failures.join('\n\n'));
  const root = await fs.mkdtemp(path.join(scratch, 'retired-'));
  await files({ nodeAgentSlots: 6, uiFont: 'Old' })(root);
  const [saved] = await quiet(() => compose(ours, root).runtime.persistSettings({ uiFont: 'Inter' }));
  assert.equal(saved.uiFont, 'Inter');
  assert.equal(JSON.parse(await fs.readFile(path.join(root, 'settings.json'), 'utf8')).nodeAgentSlots, 6);
  console.log(`${compared} values and ${Object.keys(scenarios).length} profiles match, a retired limit stays readable`);
} finally {
  await fs.rm(scratch, { recursive: true, force: true });
}
