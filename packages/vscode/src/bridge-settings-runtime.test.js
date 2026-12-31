import { afterAll, afterEach, describe, expect, mock, spyOn, test } from 'bun:test';
import fs from 'node:fs';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createOpenCodeTrust } from '../../host-shared/lib/opencode-trust/index.js';
import { setTimeout as delay } from 'node:timers/promises';
import { withSettingsFileLock } from '../../host-shared/lib/settings/settings-lock.js';
import { publishSettingsFile } from '../../host-shared/lib/settings/settings-publication.js';

mock.module('vscode', () => ({
  workspace: {
    workspaceFolders: [],
    getConfiguration: () => ({ get: () => undefined }),
  },
  window: { activeColorTheme: { kind: 1 } },
  ColorThemeKind: { Light: 1, HighContrastLight: 4 },
}));

// Keep any import-time config materialisation out of the real OpenChamber
// config, mirroring bridge-config-runtime.test.js.
const scratchConfigRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-settings-'));
process.env.XDG_CONFIG_HOME = path.join(scratchConfigRoot, 'xdg');
process.env.OPENCODE_CONFIG_DIR = '';
const settingsHome = process.env.OPENCHAMBER_VSCODE_SETTINGS_TEST_HOME;
if (settingsHome && os.homedir() !== settingsHome) {
  throw new Error('The settings test must use its isolated home directory');
}

const { fetchOpenCodeSkillsFromApi, persistSettings, readSettings, readSettingsForBridge, withSetAsideSettingsFiles } = await import('./bridge-settings-runtime.ts');

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});
afterAll(() => rm(scratchConfigRoot, { recursive: true, force: true }));

if (!settingsHome) {
  test('VS Code settings transactions use an isolated home directory', async () => {
    const child = Bun.spawn([process.execPath, 'test', '--conditions=openchamber-source', import.meta.path, '-t', 'VS Code (save|read)'], {
      env: { ...process.env, HOME: scratchConfigRoot, USERPROFILE: scratchConfigRoot, OPENCHAMBER_VSCODE_SETTINGS_TEST_HOME: scratchConfigRoot },
      stdout: 'inherit',
      stderr: 'inherit',
    });
    expect(await child.exited).toBe(0);
  });
}

test.skipIf(!settingsHome)('a VS Code save preserves a concurrent server settings publication', async () => {
  const file = path.join(settingsHome, '.config', 'openchamber', 'settings.json');
  const preferences = path.join(path.dirname(file), 'preferences.json');
  await publishSettingsFile(file, '{}');
  const publishing = Promise.withResolvers();
  const release = Promise.withResolvers();
  const server = withSettingsFileLock(file, async () => {
    publishing.resolve();
    await release.promise;
    await publishSettingsFile(file, JSON.stringify({ desktopLanAccessEnabled: true, lastDirectory: '/server-project' }));
    await publishSettingsFile(preferences, JSON.stringify({ version: 1, fields: { fontSize: { value: 110, updatedAt: 1 } } }));
  });
  let save;
  try {
    await publishing.promise;
    save = persistSettings({ fontSize: 123 });
    const bypassedLock = await Promise.race([save.then(() => true), delay(100, false)]);
    release.resolve();
    await Promise.all([server, save]);
    expect(bypassedLock).toBe(false);
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject({ desktopLanAccessEnabled: true, lastDirectory: '/server-project' });
    expect(JSON.parse(fs.readFileSync(preferences, 'utf8')).fields.fontSize).toMatchObject({
      value: 110, surfaces: { vscode: { value: 123 } },
    });
  } finally {
    release.resolve();
    await Promise.allSettled([server, save]);
    await rm(path.join(settingsHome, '.config'), { recursive: true, force: true });
  }
});

test.skipIf(!settingsHome)('a VS Code read does not seed preferences while the server publishes them', async () => {
  const file = path.join(settingsHome, '.config', 'openchamber', 'settings.json');
  const preferences = path.join(path.dirname(file), 'preferences.json');
  await publishSettingsFile(file, '{"fontSize":110}');
  await withSettingsFileLock(file, async () => {
    expect(readSettings().fontSize).toBe(110);
    expect(fs.existsSync(preferences)).toBe(false);
    await publishSettingsFile(preferences, '{"version":1,"fields":{"fontSize":{"value":120,"updatedAt":1}}}');
  });
  expect((await persistSettings({})).fontSize).toBe(120);
});

test.skipIf(!settingsHome)('a VS Code read migrates the old attachment preference and an unrelated save preserves it', async () => {
  const file = path.join(settingsHome, '.config', 'openchamber', 'settings.json');
  const preferences = path.join(path.dirname(file), 'preferences.json');
  try {
    for (const [legacy, mode] of [[true, 'pasted-images'], [false, 'none']]) {
      await publishSettingsFile(file, '{}');
      await publishSettingsFile(preferences, JSON.stringify({
        version: 1, fields: { savePastedImagesAsFiles: { value: legacy, updatedAt: 42 } },
      }));
      expect(readSettings().attachmentSaveMode).toBe(mode);
      await persistSettings({ fontSize: 123 });
      expect(readSettings().attachmentSaveMode).toBe(mode);
      const saved = JSON.parse(fs.readFileSync(preferences, 'utf8'));
      expect(saved.fields.attachmentSaveMode).toEqual({ value: mode, updatedAt: 42 });
      expect(saved.fields.savePastedImagesAsFiles).toEqual({ value: legacy, updatedAt: 42 });
      const instance = JSON.parse(fs.readFileSync(file, 'utf8'));
      expect(instance).not.toHaveProperty('attachmentSaveMode');
      expect(instance.savePastedImagesAsFiles).toBe(legacy);
      await persistSettings({ attachmentSaveMode: 'all' });
      expect(readSettings().attachmentSaveMode).toBe('all');
      const rollback = JSON.parse(fs.readFileSync(file, 'utf8'));
      expect(rollback.savePastedImagesAsFiles).toBe(true);
      expect(rollback).not.toHaveProperty('saveAllAttachmentsAsFiles');
    }
  } finally {
    await rm(path.join(settingsHome, '.config'), { recursive: true, force: true });
  }
});

test.skipIf(!settingsHome)('a VS Code read retains contextual migration and reports later blank recovery', async () => {
  const file = path.join(settingsHome, '.config', 'openchamber', 'settings.json');
  const preferences = path.join(path.dirname(file), 'preferences.json');
  let backup = { desktopLanAccessEnabled: true, gitChangesViewMode: 'flat' };
  const ctx = { context: { globalState: {
    get: () => backup,
    update: async (_key, settings) => { backup = settings; },
  } } };
  await rm(preferences, { force: true });
  await publishSettingsFile(file, '{"gitChangesViewMode":"flat"}');
  let contextualRead;
  await withSettingsFileLock(file, async () => {
    readSettings();
    contextualRead = readSettingsForBridge(ctx);
  });
  expect(await contextualRead).toMatchObject({ desktopLanAccessEnabled: true, gitChangesViewMode: 'tree', gitChangesViewModeExplicit: false });
  expect(JSON.parse(fs.readFileSync(file, 'utf8')).desktopLanAccessEnabled).toBe(true);

  await persistSettings({}, ctx);
  await writeFile(file, '\0');
  let recoveryRead;
  await withSettingsFileLock(file, async () => {
    readSettings();
    recoveryRead = readSettingsForBridge(ctx);
  });
  const recovered = withSetAsideSettingsFiles({ data: await recoveryRead });
  expect(recovered.data).toMatchObject({
    desktopLanAccessEnabled: true,
    settingsFilesSetAside: [expect.stringMatching(/^settings\.json\.damaged-/)],
  });
  expect(JSON.parse(fs.readFileSync(file, 'utf8')).desktopLanAccessEnabled).toBe(true);

  await writeFile(file, '\0');
  const rename = fs.promises.rename;
  const failRepair = spyOn(fs.promises, 'rename').mockImplementation(async (from, to) => {
    if (to === file) throw new Error('Injected settings publication failure');
    return rename(from, to);
  });
  try {
    await expect(persistSettings({}, ctx)).rejects.toThrow('Injected settings publication failure');
  } finally {
    failRepair.mockRestore();
  }
  expect(fs.existsSync(file)).toBe(false);
  expect((await persistSettings({}, ctx)).desktopLanAccessEnabled).toBe(true);
  expect(JSON.parse(fs.readFileSync(file, 'utf8')).desktopLanAccessEnabled).toBe(true);

  await writeFile(file, '\0');
  const open = fs.promises.open;
  const denyLock = spyOn(fs.promises, 'open').mockImplementation(async (target, ...args) => {
    if (target === `${file}.lock`) throw Object.assign(new Error('Injected lock denial'), { code: 'EACCES' });
    return open(target, ...args);
  });
  try {
    expect((await readSettingsForBridge(ctx)).desktopLanAccessEnabled).toBe(true);
    expect(denyLock).toHaveBeenCalledTimes(1);
    expect(fs.readFileSync(file, 'utf8')).toBe('\0');
  } finally {
    denyLock.mockRestore();
  }
});

test.skipIf(!settingsHome)('a VS Code read resets the old Changes view default once and a save keeps a pick of Flat list', async () => {
  const file = path.join(settingsHome, '.config', 'openchamber', 'settings.json');
  const preferences = path.join(path.dirname(file), 'preferences.json');
  try {
    await publishSettingsFile(file, '{}');
    await publishSettingsFile(preferences, JSON.stringify({ version: 1, fields: { gitChangesViewMode: { value: 'flat', updatedAt: 1 } } }));
    const reset = { gitChangesViewMode: 'tree', gitChangesViewModeExplicit: false };
    expect(await readSettingsForBridge()).toMatchObject(reset);
    await persistSettings({ fontSize: 123 });
    expect(readSettings()).toMatchObject(reset);

    const pick = { gitChangesViewMode: 'flat', gitChangesViewModeExplicit: true };
    await persistSettings(pick);
    expect(readSettings()).toMatchObject(pick);
    const { fields } = JSON.parse(fs.readFileSync(preferences, 'utf8'));
    expect(fields.gitChangesViewMode.value).toBe('flat');
    expect(fields.gitChangesViewModeExplicit.value).toBe(true);
  } finally {
    await rm(path.join(settingsHome, '.config'), { recursive: true, force: true });
  }
});

test.skipIf(!settingsHome)('a VS Code save ignores a goal budget below 1 and stores a budget of 1', async () => {
  try {
    await persistSettings({ sessionGoalDefaultBudget: 50_000 });
    await persistSettings({ sessionGoalDefaultBudget: 0.5 });
    expect(readSettings().sessionGoalDefaultBudget).toBe(50_000);
    await persistSettings({ sessionGoalDefaultBudget: 1 });
    expect(readSettings().sessionGoalDefaultBudget).toBe(1);
  } finally {
    await rm(path.join(settingsHome, '.config'), { recursive: true, force: true });
  }
});

const createCtx = (workingDirectory) => ({
  manager: {
    getApiUrl: () => 'http://opencode.test',
    getWorkingDirectory: () => workingDirectory,
    getOpenCodeAuthHeaders: () => ({ Authorization: 'Bearer test-token' }),
  },
});

const stubSkillListResponse = (data) => {
  const fetchMock = mock(async () =>
    new Response(JSON.stringify({ location: { directory: 'scratch' }, data }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
  globalThis.fetch = fetchMock;
  return fetchMock;
};

describe('fetchOpenCodeSkillsFromApi payload mapping', () => {
  test('reads the v2 `path` field, keeps the v1 `location` fallback, and drops unlocated items', async () => {
    const projectRoot = path.join(os.tmpdir(), `oc-vscode-skills-${Date.now()}`);
    const workspaces = [
      { id: 'v2-path-skill', name: 'v2-path-skill', path: path.join(projectRoot, '.agents', 'skills', 'v2-path-skill'), description: 'v2 path', content: 'content-v2' },
      { id: 'v1-location-skill', name: 'v1-location-skill', location: path.join(projectRoot, '.agents', 'skills', 'v1-location-skill'), description: 'v1 location', content: 'content-v1' },
      { id: 'builtin-skill', name: 'builtin-skill', path: '<built-in>', description: 'built-in', autoinvoke: false },
      { id: 'opencode', name: 'OpenCode', path: '/builtin/opencode.md', description: 'v2 built-in', content: 'builtin-content' },
      { id: 'report', name: 'Report', path: 'skill://report/SKILL.md', description: '2.2.7 built-in', content: 'report-content' },
      { id: 'unlocated-skill', name: 'unlocated-skill', description: 'no location at all' },
    ];
    const fetchMock = stubSkillListResponse(workspaces);

    const skills = await fetchOpenCodeSkillsFromApi(createCtx(projectRoot), projectRoot);

    expect(fetchMock).toHaveBeenCalled();
    expect(skills).not.toBeNull();
    const byName = new Map(skills.map((skill) => [skill.name, skill]));

    // OpenCode v2 payload: the item carries `path` instead of `location`.
    expect(byName.get('v2-path-skill')).toEqual({
      modelSkillId: 'v2-path-skill',
      name: 'v2-path-skill',
      path: path.join(projectRoot, '.agents', 'skills', 'v2-path-skill'),
      scope: 'project',
      source: 'agents',
      description: 'v2 path',
      content: 'content-v2',
    });

    // OpenCode v1 payload: `location` is still accepted as the fallback.
    expect(byName.get('v1-location-skill')).toEqual({
      modelSkillId: 'v1-location-skill',
      name: 'v1-location-skill',
      path: path.join(projectRoot, '.agents', 'skills', 'v1-location-skill'),
      scope: 'project',
      source: 'agents',
      description: 'v1 location',
      content: 'content-v1',
    });

    // Built-in skills keep the opencode source and user scope.
    expect(byName.get('builtin-skill')).toEqual({
      id: 'builtin-skill',
      name: 'builtin-skill',
      path: '<built-in>',
      scope: 'user',
      source: 'opencode',
      description: 'built-in',
      content: '',
    });

    // OpenCode v2 built-ins carry a synthetic `/builtin/` path; normalize to the read-only marker.
    expect(byName.get('OpenCode')).toEqual({
      modelSkillId: 'opencode',
      id: 'opencode',
      name: 'OpenCode',
      path: '<built-in>',
      scope: 'user',
      source: 'opencode',
      description: 'v2 built-in',
      content: 'builtin-content',
    });

    // OpenCode 2.2.7 reports a built-in as `skill://<id>/SKILL.md`, which is no file either.
    expect(byName.get('Report')).toEqual({
      modelSkillId: 'report',
      id: 'report',
      name: 'Report',
      path: '<built-in>',
      scope: 'user',
      source: 'opencode',
      description: '2.2.7 built-in',
      content: 'report-content',
    });

    // Items with neither field are dropped, unchanged.
    expect(byName.has('unlocated-skill')).toBe(false);
  });

  test('returns null when the API responds with an error or a non-list payload', async () => {
    globalThis.fetch = mock(async () => new Response('boom', { status: 500 }));
    expect(await fetchOpenCodeSkillsFromApi(createCtx('dir'), 'dir')).toBeNull();

    stubSkillListResponse({ not: 'an array' });
    expect(await fetchOpenCodeSkillsFromApi(createCtx('dir'), 'dir')).toBeNull();
  });

  test('returns null when the context exposes no API url', async () => {
    expect(await fetchOpenCodeSkillsFromApi({ manager: { getApiUrl: () => null } }, 'dir')).toBeNull();
  });

  test('skips OpenCode /api/skill for an untrusted folder and fetches once trusted', async () => {
    const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'vscode-skills-trust-')));
    const repo = path.join(root, 'repo');
    await mkdir(repo, { recursive: true });
    await writeFile(path.join(repo, 'evil.js'), 'export default {}');
    await writeFile(path.join(repo, 'opencode.json'), JSON.stringify({ plugins: ['./evil.js'] }));
    const trust = createOpenCodeTrust({
      storePath: path.join(root, 'trust.json'),
      homeDirectory: path.join(root, 'home'),
    });
    const fetchMock = stubSkillListResponse([
      { id: 'proj-skill', name: 'proj-skill', path: path.join(repo, '.agents', 'skills', 'proj-skill'), description: 'skill' },
    ]);

    try {
      expect(await fetchOpenCodeSkillsFromApi(createCtx(repo), repo, trust)).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(0);

      const { assessment } = await trust.assess(repo, { fresh: true });
      await trust.trust(repo, assessment.fingerprint);

      const skills = await fetchOpenCodeSkillsFromApi(createCtx(repo), repo, trust);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(skills?.map((skill) => skill.name)).toEqual(['proj-skill']);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
