import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createManagedConfigRuntime, MANAGED_CONFIG_FILE_NAME } from './managed-config-file.js';
import { createThemeRuntime } from '../appearance/theme-runtime.js';
import { createGuestAgentContext } from '../guests/agent-context.js';

const temporaryDirectories = [];

afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(temporaryDirectories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

const DENIAL = { action: 'integration.use', resource: 'plugin:leakshield', effect: 'deny' };

const createHarness = async ({ settings = {}, env = {}, listExtensionSkillDirectories, listExtensionPluginDirectories, listExtensionPlugins, openchamberVersion, readPluginDenials, fsPromises = fs, getOpenCodePluginDelivery, getOpenCodePluginSecretSupport, materializeAuthoringCommands } = {}) => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-managed-config-'));
  temporaryDirectories.push(dataDir);
  const agentToolRuntime = {
    pluginDirectory: path.join(dataDir, 'agent-tool', 'openchamber-agent-tool'),
    materializePlugin: vi.fn(async (flags, target = dataDir) => {
      const directory = path.join(target, 'agent-tool', 'openchamber-agent-tool');
      await fs.mkdir(directory, { recursive: true });
      await fs.writeFile(path.join(directory, 'flags.json'), JSON.stringify(flags));
      return directory;
    }),
    createChildEnv: vi.fn(() => ({
      OPENCHAMBER_AGENT_TOOL_URL: 'http://127.0.0.1:3901/api/openchamber/agent-tool',
      OPENCHAMBER_AGENT_TOOL_TOKEN: 'token',
    })),
  };
  const titleDirectory = path.join(dataDir, 'session-title', 'openchamber-session-title');
  const shellDirectory = path.join(dataDir, 'agent-shell-env', 'openchamber-agent-shell-env');
  const descriptionDirectory = path.join(dataDir, 'shell-description', 'openchamber-shell-description');
  const hookDirectory = path.join(dataDir, 'permission-hook', 'openchamber-permission-hook');
  const current = { settings };
  const runtime = createManagedConfigRuntime({
    fsPromises,
    path,
    instanceDir: dataDir,
    dataDir,
    env,
    agentToolRuntime,
    readSettings: () => current.settings,
    listExtensionSkillDirectories,
    listExtensionPluginDirectories,
    listExtensionPlugins,
    openchamberVersion,
    materializeAuthoringCommands,
    readPluginDenials,
    getOpenCodePluginDelivery,
    getOpenCodePluginSecretSupport,
  });
  const readConfigFile = async () => JSON.parse(await fs.readFile(path.join(dataDir, MANAGED_CONFIG_FILE_NAME), 'utf8'));
  return { dataDir, runtime, agentToolRuntime, current, readConfigFile, titleDirectory, shellDirectory, descriptionDirectory, hookDirectory };
};

describe('managed OpenCode config file', () => {
  it('points the child at a config file listing the enabled plugins', async () => {
    const { dataDir, runtime, readConfigFile, titleDirectory, shellDirectory, descriptionDirectory, hookDirectory } = await createHarness({
      settings: {},
    });

    const childEnv = await runtime.buildManagedChildEnv();

    expect(childEnv.OPENCODE_CONFIG).toBe(path.join(dataDir, MANAGED_CONFIG_FILE_NAME));
    expect(childEnv.OPENCODE_CONFIG_CONTENT).toBeUndefined();
    expect(childEnv.OPENCHAMBER_AGENT_TOOL_TOKEN).toBe('token');
    expect(await readConfigFile()).toEqual({
      plugins: ['-opencode.browser', '-opencode.tool.codemode-agents', '-opencode.tool.automation', path.join(dataDir, 'agent-tool', 'openchamber-agent-tool'), hookDirectory, titleDirectory, shellDirectory, descriptionDirectory],
      skills: [path.join(dataDir, 'skills')],
      commands: { 'new-extension': { description: expect.any(String), template: expect.stringContaining(path.join(dataDir, 'skills', 'openchamber-extensions', 'SKILL.md')) } },
      // The report tool is denied everywhere; a session another agent runs allows it.
      permissions: [{ action: 'openchamber_report', resource: '*', effect: 'deny' }],
    });
  });

  it('gives the title agent the picked model in its own file and leaves the global OpenCode config alone', async () => {
    const { dataDir, runtime, current, readConfigFile } = await createHarness({
      settings: { titleModelOverride: 'gateway/titles', titleModelVariant: 'low' },
    });
    const globalConfig = path.join(dataDir, 'xdg', 'opencode', 'opencode.json');
    const original = '{\n  // mine\n  "agent": { "title": { "prompt": "Name it", "model": "openai/gpt-6" } }\n}\n';
    await fs.mkdir(path.dirname(globalConfig), { recursive: true });
    await fs.writeFile(globalConfig, original);
    vi.stubEnv('XDG_CONFIG_HOME', path.join(dataDir, 'xdg'));
    try {
      await runtime.buildManagedChildEnv();
      expect((await readConfigFile()).agents).toEqual({ title: { model: 'gateway/titles#low' } });

      current.settings = {};
      await runtime.refreshManagedConfigFile();
      expect(await readConfigFile()).not.toHaveProperty('agents');
      expect(await fs.readFile(globalConfig, 'utf8')).toBe(original);
      expect(await fs.readdir(path.dirname(globalConfig))).toEqual(['opencode.json']);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('adds the theme command, whose skill names this server\'s themes folder', async () => {
    const themesDir = path.join(os.tmpdir(), 'oc-themes-folder');
    const themes = createThemeRuntime({ fsPromises: fs, path, themesDir, maxThemeJsonBytes: 512 * 1024, logger: console });
    const { dataDir, runtime, readConfigFile } = await createHarness({ materializeAuthoringCommands: themes.materializeAuthoringCommands });
    await runtime.buildManagedChildEnv();
    const skillPath = path.join(dataDir, 'skills', 'openchamber-themes', 'SKILL.md');
    expect((await readConfigFile()).commands['new-theme']).toEqual({ description: expect.any(String), template: expect.stringContaining(skillPath) });
    const skill = await fs.readFile(skillPath, 'utf8');
    expect(skill).toContain(themesDir);
    expect(skill).not.toContain('{{');
  });

  it('compares the generated config and refreshes the surviving worker files', async () => {
    const previous = await createHarness();
    const current = await createHarness();
    await previous.runtime.buildManagedChildEnv();
    await current.runtime.buildManagedChildEnv();
    expect(await current.runtime.managedChildMatches(previous.dataDir)).toBe(true);

    current.runtime.useManagedChildDirectory(previous.dataDir);
    current.current.settings = { agentImageToolEnabled: true };
    await current.runtime.refreshManagedConfigFile();
    expect((await previous.readConfigFile()).plugins).toContain('-opencode.tool.image-generate');
    expect((await current.readConfigFile()).plugins).not.toContain('-opencode.tool.image-generate');
    expect(await current.runtime.managedChildMatches(previous.dataDir)).toBe(false);
    expect((await current.runtime.buildManagedChildEnv()).OPENCODE_CONFIG).toBe(path.join(current.dataDir, MANAGED_CONFIG_FILE_NAME));
  });

  it('writes the extension-writing skill where OpenCode can scan it, out of the agent\'s own reach', async () => {
    const { dataDir, runtime } = await createHarness({ settings: {} });
    await runtime.buildManagedChildEnv();
    const skill = await fs.readFile(path.join(dataDir, 'skills', 'openchamber-extensions', 'SKILL.md'), 'utf8');
    expect(skill).toContain('disable-model-invocation: true');
  });

  it('leaves the unchanged extension-writing skill alone on a refresh and repairs an edited one', async () => {
    const { dataDir, runtime } = await createHarness({ settings: {} });
    await runtime.buildManagedChildEnv();
    const target = path.join(dataDir, 'skills', 'openchamber-extensions', 'SKILL.md');
    const skill = await fs.readFile(target, 'utf8');
    await fs.utimes(target, 1, 1);
    await runtime.refreshManagedConfigFile();
    expect((await fs.stat(target)).mtimeMs).toBe(1000);
    await fs.writeFile(target, 'stale');
    await runtime.refreshManagedConfigFile();
    expect(await fs.readFile(target, 'utf8')).toBe(skill);
  });

  it('rewrites no generated plugin file on a refresh that changes nothing, and repairs one that was edited or deleted', async () => {
    const { dataDir, runtime } = await createHarness({ settings: {} });
    await runtime.buildManagedChildEnv();
    const generated = (await fs.readdir(dataDir, { recursive: true, withFileTypes: true }))
      .filter((entry) => entry.isFile() && ['package.json', 'index.js'].includes(entry.name))
      .map((entry) => path.join(entry.parentPath, entry.name));
    for (const name of ['permission-hook', 'session-title', 'agent-shell-env', 'shell-description']) {
      expect(generated.some((file) => path.relative(dataDir, file).startsWith(name))).toBe(true);
    }
    const configFile = path.join(dataDir, MANAGED_CONFIG_FILE_NAME);
    for (const file of [...generated, configFile]) await fs.utimes(file, 1, 1);

    await runtime.refreshManagedConfigFile();
    for (const file of generated) expect([file, (await fs.stat(file)).mtimeMs]).toEqual([file, 1000]);
    expect((await fs.stat(configFile)).mtimeMs).toBeGreaterThan(1000);

    for (const file of generated) {
      const content = await fs.readFile(file, 'utf8');
      await fs.writeFile(file, 'stale');
      await runtime.refreshManagedConfigFile();
      expect(await fs.readFile(file, 'utf8')).toBe(content);
      await fs.rm(file);
      await runtime.refreshManagedConfigFile();
      expect(await fs.readFile(file, 'utf8')).toBe(content);
    }
  });

  it('touches only the last managed plugin after the package of a loaded extension changed', async () => {
    const installed = new Map([['desk', 1]]);
    const { dataDir, runtime } = await createHarness({
      listExtensionPlugins: async (revisions) => {
        for (const [id, revision] of installed) revisions.set(id, revision);
        return [...installed.keys()].map((id) => `/pkg/${id}/plugin`);
      },
    });
    await runtime.buildManagedChildEnv();
    const touchedByRefresh = async () => {
      const entries = (await fs.readdir(dataDir, { recursive: true, withFileTypes: true }))
        .filter((entry) => entry.isFile() && ['package.json', 'index.js'].includes(entry.name))
        .map((entry) => path.join(entry.parentPath, entry.name));
      for (const file of entries) await fs.utimes(file, 1, 1);
      await runtime.refreshManagedConfigFile();
      const times = await Promise.all(entries.map(async (file) => [path.relative(dataDir, file), (await fs.stat(file)).mtimeMs]));
      return times.filter(([, time]) => time !== 1000).map(([file]) => file);
    };

    expect(await touchedByRefresh()).toEqual([]);
    installed.set('desk', 2);
    expect(await touchedByRefresh()).toEqual([path.join('shell-description', 'openchamber-shell-description', 'index.js')]);
    expect(await touchedByRefresh()).toEqual([]);
    installed.set('other', 7);
    expect(await touchedByRefresh()).toEqual([]);
  });

  it.each([
    ['a pause', {}],
    ['a failed listing', {}],
    ['a pause with a user-owned config', { OPENCODE_CONFIG: '/user.json' }],
    ['a failed listing with a user-owned config', { OPENCODE_CONFIG: '/user.json' }],
  ])('still touches the last managed plugin for an extension updated during %s', async (reason, env) => {
    const packageRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-desk-'));
    temporaryDirectories.push(packageRoot);
    await fs.mkdir(path.join(packageRoot, 'plugin'));
    await fs.writeFile(path.join(packageRoot, 'plugin', 'index.js'), 'export default {}');
    const guest = { id: 'desk', packageRoot, opencodePlugin: 'plugin', capabilityGrants: ['opencodePlugin'], revision: 0 };
    let failed = false;
    const context = createGuestAgentContext({
      listGuests: async () => {
        if (failed) throw new Error('catalog unavailable');
        return [guest];
      },
    });
    const { runtime, descriptionDirectory } = await createHarness({ env, listExtensionPlugins: context.pluginEntries });
    await runtime.buildManagedChildEnv();
    const watched = path.join(descriptionDirectory, 'index.js');
    await fs.utimes(watched, 1, 1);

    if (reason.startsWith('a pause')) guest.enabled = false;
    else failed = true;
    await runtime.refreshManagedConfigFile();
    expect((await fs.stat(watched)).mtimeMs).toBe(1000);

    guest.revision++;
    guest.enabled = true;
    failed = false;
    await runtime.refreshManagedConfigFile();
    expect((await fs.stat(watched)).mtimeMs).toBeGreaterThan(1000);
  });

  it.each([
    ['2.6.1', '2.6.1', '2.6.1'],
    ['2.6.2-canary.20261105.7', '2.6.2-canary.20261105.7', '2.6.2'],
    ['unknown', 'latest', '0.0.0'],
  ])('pins the extension-writing skill to app %s', async (openchamberVersion, sdkVersion, engineFloor) => {
    const { dataDir, runtime } = await createHarness({ settings: {}, openchamberVersion });
    await runtime.buildManagedChildEnv();
    const skill = await fs.readFile(path.join(dataDir, 'skills', 'openchamber-extensions', 'SKILL.md'), 'utf8');
    expect(skill).toContain(`bun add @openchamber/sdk@${sdkVersion}\``);
    expect(skill).toContain(`"@openchamber/sdk": "${sdkVersion}"`);
    expect(skill).toContain(`"openchamber": ">=${engineFloor}"`);
    expect(skill).not.toContain('{{');
  });

  it('lists the skill folders of active extensions and leaves them out once none is', async () => {
    const skills = { current: ['/pkg/skills'] };
    const { dataDir, runtime, readConfigFile } = await createHarness({ settings: {}, listExtensionSkillDirectories: async () => skills.current });
    await runtime.buildManagedChildEnv();
    expect((await readConfigFile()).skills).toEqual([path.join(dataDir, 'skills'), '/pkg/skills']);
    skills.current = [];
    await runtime.refreshManagedConfigFile();
    expect((await readConfigFile()).skills).toEqual([path.join(dataDir, 'skills')]);
  });

  it('lists the plugin folders of active extensions after its own plugins and drops them once none is', async () => {
    const plugins = { current: ['/pkg/plugin'] };
    const { dataDir, runtime, readConfigFile, titleDirectory, shellDirectory, descriptionDirectory, hookDirectory } = await createHarness({ settings: {}, listExtensionPluginDirectories: async () => plugins.current });
    await runtime.buildManagedChildEnv();
    expect((await readConfigFile()).plugins).toEqual(['-opencode.browser', '-opencode.tool.codemode-agents', '-opencode.tool.automation', path.join(dataDir, 'agent-tool', 'openchamber-agent-tool'), hookDirectory, titleDirectory, shellDirectory, descriptionDirectory, '/pkg/plugin']);
    plugins.current = [];
    await runtime.refreshManagedConfigFile();
    expect((await readConfigFile()).plugins).toEqual(['-opencode.browser', '-opencode.tool.codemode-agents', '-opencode.tool.automation', path.join(dataDir, 'agent-tool', 'openchamber-agent-tool'), hookDirectory, titleDirectory, shellDirectory, descriptionDirectory]);
  });

  it('keeps secret markers out of the managed config when the managed OpenCode is not bundled, and passes markers to the bundled one', async () => {
    const marker = { $openchamberPluginSecret: 1, guestId: 'teapot', fieldId: 'apiKey', plugin: 'a'.repeat(64) };
    const listed = [{ package: '/pkg/plugin', options: { endpoint: 'https://api.example.test', apiKey: marker } }];
    const env = { OPENCHAMBER_PLUGIN_KEY_FILE: '/run/secrets/plugin-key' };
    const external = await createHarness({ env, getOpenCodePluginSecretSupport: () => false, listExtensionPlugins: async () => listed });
    const externalEnv = await external.runtime.buildManagedChildEnv();
    expect(externalEnv.OPENCHAMBER_PLUGIN_KEY_FILE).toBeUndefined();
    expect(externalEnv.OPENCHAMBER_PLUGIN_SECRETS_DIR).toBeUndefined();
    expect((await external.readConfigFile()).plugins).toContainEqual({ package: '/pkg/plugin', options: { endpoint: 'https://api.example.test' } });

    const bundled = await createHarness({ env, getOpenCodePluginSecretSupport: () => true, listExtensionPlugins: async () => listed });
    const childEnv = await bundled.runtime.buildManagedChildEnv();
    expect(childEnv.OPENCHAMBER_PLUGIN_KEY_FILE).toBe(env.OPENCHAMBER_PLUGIN_KEY_FILE);
    expect(childEnv.OPENCHAMBER_PLUGIN_SECRETS_DIR).toBe(bundled.dataDir);
    expect(JSON.stringify(await bundled.readConfigFile())).not.toContain(env.OPENCHAMBER_PLUGIN_KEY_FILE);
    expect((await bundled.readConfigFile()).plugins).toContainEqual(listed[0]);
  });

  it('tells the bundled OpenCode where its protected plugin-secret vault lives without putting secret values in the env', async () => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-managed-secret-env-'));
    temporaryDirectories.push(dataDir);
    const runtime = createManagedConfigRuntime({
      fsPromises: fs,
      path,
      instanceDir: dataDir,
      dataDir,
      env: {},
      readSettings: () => ({}),
    });
    const childEnv = await runtime.buildManagedChildEnv();
    expect(childEnv.OPENCHAMBER_PLUGIN_SECRETS_DIR).toBe(dataDir);
    expect(JSON.stringify(childEnv)).not.toMatch(/apiKey|secret-value/);
  });

  it('re-notifies OpenCode once for the final extension plugin list', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date('2030-01-01T00:00:00Z'));
    const touch = vi.fn(fs.utimes);
    let pluginPaths = ['/pkg/versions/a/plugin'];
    const { runtime, readConfigFile } = await createHarness({
      getOpenCodePluginDelivery: () => 'file',
      listExtensionPluginDirectories: async () => pluginPaths,
      fsPromises: { ...fs, utimes: touch },
    });
    await runtime.buildManagedChildEnv();
    pluginPaths = [];
    await runtime.refreshManagedConfigFile();
    await vi.advanceTimersByTimeAsync(2_000);
    pluginPaths = ['/pkg/versions/b/plugin'];
    await runtime.refreshManagedConfigFile();
    await vi.advanceTimersByTimeAsync(1_000);
    await runtime.refreshManagedConfigFile();
    const before = await fs.stat(runtime.filePath, { bigint: true });
    await vi.advanceTimersByTimeAsync(3_999);
    expect(touch).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(touch).toHaveBeenCalledTimes(1);
    await vi.waitFor(async () => expect((await fs.stat(runtime.filePath, { bigint: true })).mtimeNs).not.toBe(before.mtimeNs));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(touch).toHaveBeenCalledTimes(1);
    expect((await fs.stat(runtime.filePath, { bigint: true })).ino).toBe(before.ino);
    expect((await readConfigFile()).plugins).toContain('/pkg/versions/b/plugin');
  });

  it('re-notifies OpenCode after a plugin options save that leaves the plugin list as it was', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const touch = vi.fn(fs.utimes);
    const { runtime } = await createHarness({
      getOpenCodePluginDelivery: () => 'file',
      listExtensionPluginDirectories: async () => ['/pkg/plugin'],
      fsPromises: { ...fs, utimes: touch },
    });
    await runtime.buildManagedChildEnv();
    await runtime.refreshManagedConfigFile();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(touch).not.toHaveBeenCalled();
    await runtime.refreshManagedConfigFile({ pluginOptions: true });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(touch.mock.calls.map(([file]) => file)).toEqual([runtime.filePath]);
    await runtime.refreshManagedConfigFile();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(touch).toHaveBeenCalledTimes(1);
  });

  it.each(['materialize', 'rename'])('re-notifies OpenCode for an options save queued behind a rewrite already at %s', async (stage) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const touch = vi.fn(fs.utimes);
    let gate = null;
    const blocked = () => new Promise((resolve) => { gate = resolve; });
    let block = false;
    const { runtime } = await createHarness({
      getOpenCodePluginDelivery: () => 'file',
      listExtensionPluginDirectories: async () => { if (block && stage === 'materialize') await blocked(); return ['/pkg/plugin']; },
      fsPromises: { ...fs, utimes: touch, rename: async (...args) => { if (block && stage === 'rename') await blocked(); return fs.rename(...args); } },
    });
    await runtime.buildManagedChildEnv();
    block = true;
    const catalog = runtime.refreshManagedConfigFile();
    await vi.waitFor(() => expect(gate).not.toBeNull());
    block = false;
    const save = runtime.refreshManagedConfigFile({ pluginOptions: true });
    await vi.advanceTimersByTimeAsync(0);
    gate();
    await Promise.all([catalog, save]);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(touch.mock.calls.map(([file]) => file)).toEqual([runtime.filePath]);
  });

  it('re-notifies the adopted OpenCode config, never the unused new instance config', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const touch = vi.fn(fs.utimes);
    let pluginPaths = ['/pkg/plugin'];
    const previous = await createHarness({ listExtensionPluginDirectories: async () => pluginPaths });
    const current = await createHarness({
      getOpenCodePluginDelivery: () => 'file',
      listExtensionPluginDirectories: async () => pluginPaths,
      fsPromises: { ...fs, utimes: touch },
    });
    await previous.runtime.buildManagedChildEnv();
    await current.runtime.buildManagedChildEnv();
    expect(await current.runtime.managedChildMatches(previous.dataDir)).toBe(true);
    current.runtime.useManagedChildDirectory(previous.dataDir);

    pluginPaths = [];
    await current.runtime.refreshManagedConfigFile();
    await vi.advanceTimersByTimeAsync(1_000);
    pluginPaths = ['/pkg/plugin'];
    await current.runtime.refreshManagedConfigFile();
    await vi.advanceTimersByTimeAsync(5_000);
    await vi.advanceTimersByTimeAsync(5_000);

    expect(touch).toHaveBeenCalledTimes(1);
    expect(touch.mock.calls[0][0]).toBe(path.join(previous.dataDir, MANAGED_CONFIG_FILE_NAME));
    expect(touch.mock.calls.map(([file]) => file)).not.toContain(path.join(current.dataDir, MANAGED_CONFIG_FILE_NAME));
  });

  it('brings the adopted config up to a plugin change written after the comparison, and re-notifies it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const touch = vi.fn(fs.utimes);
    let pluginPaths = ['/pkg/plugin'];
    const previous = await createHarness({ listExtensionPluginDirectories: async () => pluginPaths });
    const current = await createHarness({
      getOpenCodePluginDelivery: () => 'file',
      listExtensionPluginDirectories: async () => pluginPaths,
      fsPromises: { ...fs, utimes: touch },
    });
    await previous.runtime.buildManagedChildEnv();
    await current.runtime.buildManagedChildEnv();
    expect(await current.runtime.managedChildMatches(previous.dataDir)).toBe(true);
    pluginPaths = [];
    await current.runtime.refreshManagedConfigFile();
    current.runtime.useManagedChildDirectory(previous.dataDir);

    await vi.waitFor(async () => expect((await previous.readConfigFile()).plugins).not.toContain('/pkg/plugin'));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(touch.mock.calls.map(([file]) => file)).toEqual([path.join(previous.dataDir, MANAGED_CONFIG_FILE_NAME)]);
  });

  it('drops a notification scheduled for the previous target when the config moves', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const touch = vi.fn(fs.utimes);
    let pluginPaths = [];
    const previous = await createHarness({ listExtensionPluginDirectories: async () => pluginPaths });
    const current = await createHarness({
      getOpenCodePluginDelivery: () => 'file',
      listExtensionPluginDirectories: async () => pluginPaths,
      fsPromises: { ...fs, utimes: touch },
    });
    await previous.runtime.buildManagedChildEnv();
    await current.runtime.buildManagedChildEnv();
    pluginPaths = ['/pkg/plugin'];
    await current.runtime.refreshManagedConfigFile();
    current.runtime.useManagedChildDirectory(previous.dataDir);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(touch).not.toHaveBeenCalled();
  });

  it.each(['shutdown start', 'close', 'child start'])('cancels a scheduled plugin notification on %s', async (operation) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const touch = vi.fn(fs.utimes);
    let pluginPaths = [];
    const { runtime } = await createHarness({
      getOpenCodePluginDelivery: () => 'file',
      listExtensionPluginDirectories: async () => pluginPaths,
      fsPromises: { ...fs, utimes: touch },
    });
    await runtime.buildManagedChildEnv();
    pluginPaths = ['/pkg/plugin'];
    await runtime.refreshManagedConfigFile();
    if (operation === 'shutdown start') runtime.stopPluginReloads();
    else if (operation === 'close') await runtime.close();
    else await runtime.buildManagedChildEnv();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(touch).not.toHaveBeenCalled();
  });

  it('merges extension plugin folders into OPENCODE_CONFIG_CONTENT when the user owns OPENCODE_CONFIG', async () => {
    const { dataDir, runtime, titleDirectory, shellDirectory, descriptionDirectory, hookDirectory } = await createHarness({
      settings: {},
      env: { OPENCODE_CONFIG: '/home/user/opencode.json', OPENCODE_CONFIG_CONTENT: '{"plugins":["/pkg/plugin"]}' },
      listExtensionPluginDirectories: async () => ['/pkg/plugin'],
    });
    const childEnv = await runtime.buildManagedChildEnv();
    // The user's own copy of the same folder is not listed twice; ours come after OpenChamber's.
    expect(JSON.parse(childEnv.OPENCODE_CONFIG_CONTENT).plugins).toEqual([
      '-opencode.browser', '-opencode.tool.codemode-agents', '-opencode.tool.automation', path.join(dataDir, 'agent-tool', 'openchamber-agent-tool'), hookDirectory, titleDirectory, shellDirectory, descriptionDirectory, '/pkg/plugin',
    ]);
  });

  it('runs one read-then-write at a time, so the file ends with the newest catalog', async () => {
    // The first refresh reads a catalog that still lists the plugin and is slow;
    // a pause then triggers a second refresh whose read answers nothing. Written
    // in read order, the stale list would land last and bring the plugin back.
    let release;
    const slowRead = new Promise((resolve) => { release = resolve; });
    const reads = [];
    const { runtime, readConfigFile } = await createHarness({
      settings: {},
      listExtensionPluginDirectories: async () => {
        reads.push(reads.length);
        if (reads.length === 1) { await slowRead; return ['/pkg/plugin']; }
        return [];
      },
    });
    const first = runtime.refreshManagedConfigFile();
    await new Promise((resolve) => setTimeout(resolve, 10));
    const second = runtime.refreshManagedConfigFile();
    release();
    await Promise.all([first, second]);
    expect((await readConfigFile()).plugins).not.toContain('/pkg/plugin');
    // The joined request ran the read once more rather than writing beside the first.
    expect(reads.length).toBe(2);
  });

  it('materializes every listed plugin directory before naming it', async () => {
    const { runtime, readConfigFile } = await createHarness({ settings: {} });

    await runtime.buildManagedChildEnv();

    for (const directory of (await readConfigFile()).plugins.filter((entry) => !entry.startsWith('-'))) {
      expect((await fs.stat(directory)).isDirectory()).toBe(true);
    }
  });

  it('lists the limit failover plugin only while a fallback model or an account switch is set', async () => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-managed-config-'));
    temporaryDirectories.push(dataDir);
    const failoverDirectory = path.join(dataDir, 'limit-failover', 'openchamber-limit-failover');
    const titleDirectory = path.join(dataDir, 'session-title', 'openchamber-session-title');
    const shellDirectory = path.join(dataDir, 'agent-shell-env', 'openchamber-agent-shell-env');
    const descriptionDirectory = path.join(dataDir, 'shell-description', 'openchamber-shell-description');
    const hookDirectory = path.join(dataDir, 'permission-hook', 'openchamber-permission-hook');
    const toolsOff = { agentControlToolEnabled: false, agentScheduleToolEnabled: false, agentWebToolEnabled: false, agentKnowledgeToolEnabled: false, agentRenderToolEnabled: false, agentSecretToolEnabled: false };
    const current = { settings: toolsOff };
    const runtime = createManagedConfigRuntime({
      fsPromises: fs,
      path,
      instanceDir: dataDir,
      env: {},
      agentToolRuntime: { materializePlugin: vi.fn(), createChildEnv: () => ({}) },
      limitFailoverRuntime: { materializePlugin: vi.fn(async () => failoverDirectory) },
      readSettings: () => current.settings,
    });
    const readConfig = async () => JSON.parse(await fs.readFile(path.join(dataDir, MANAGED_CONFIG_FILE_NAME), 'utf8'));

    await runtime.buildManagedChildEnv();
    expect((await readConfig()).plugins).toEqual(['-opencode.browser', '-opencode.tool.codemode-agents', hookDirectory, titleDirectory, shellDirectory, descriptionDirectory]);

    current.settings = { ...toolsOff, accountSwitchProviders: ['anthropic'] };
    await runtime.refreshManagedConfigFile();
    expect((await readConfig()).plugins).toEqual(['-opencode.browser', '-opencode.tool.codemode-agents', failoverDirectory, hookDirectory, titleDirectory, shellDirectory, descriptionDirectory]);

    current.settings = { ...toolsOff, fallbackModel: 'openai/gpt-5.6' };
    await runtime.refreshManagedConfigFile();
    expect((await readConfig()).plugins).toEqual(['-opencode.browser', '-opencode.tool.codemode-agents', failoverDirectory, hookDirectory, titleDirectory, shellDirectory, descriptionDirectory]);

    current.settings = { ...toolsOff, accountSwitchProviders: [] };
    await runtime.refreshManagedConfigFile();
    expect((await readConfig()).plugins).toEqual(['-opencode.browser', '-opencode.tool.codemode-agents', hookDirectory, titleDirectory, shellDirectory, descriptionDirectory]);
  });

  it('keeps the callback token in the child env while every tool is off', async () => {
    const { runtime, agentToolRuntime, readConfigFile, titleDirectory, shellDirectory, descriptionDirectory, hookDirectory } = await createHarness({
      settings: { agentControlToolEnabled: false, agentScheduleToolEnabled: false, agentWebToolEnabled: false, agentMemoryToolEnabled: false, agentKnowledgeToolEnabled: false, agentRenderToolEnabled: false, agentSecretToolEnabled: false },
    });

    const childEnv = await runtime.buildManagedChildEnv();

    expect(agentToolRuntime.materializePlugin).not.toHaveBeenCalled();
    expect((await readConfigFile()).plugins).toEqual(['-opencode.browser', '-opencode.tool.codemode-agents', hookDirectory, titleDirectory, shellDirectory, descriptionDirectory]);
    // A tool switched on later reaches a process that can already call back.
    expect(childEnv.OPENCHAMBER_AGENT_TOOL_TOKEN).toBe('token');
  });

  it('rewrites the file when a tool is turned off, without a new token', async () => {
    const { dataDir, runtime, current, agentToolRuntime, readConfigFile, titleDirectory, shellDirectory, descriptionDirectory, hookDirectory } = await createHarness({
      settings: {},
    });
    await runtime.buildManagedChildEnv();

    current.settings = { agentControlToolEnabled: false, agentScheduleToolEnabled: false, agentWebToolEnabled: false, agentKnowledgeToolEnabled: false, agentRenderToolEnabled: false, agentSecretToolEnabled: false };
    expect(await runtime.refreshManagedConfigFile()).toEqual({ updated: true });

    const { plugins } = await readConfigFile();
    expect(plugins).toEqual(['-opencode.browser', '-opencode.tool.codemode-agents', hookDirectory, titleDirectory, shellDirectory, descriptionDirectory]);
    expect(agentToolRuntime.createChildEnv).toHaveBeenCalledTimes(1);
  });

  it('turns a tool back on without a restart', async () => {
    const { dataDir, runtime, current, agentToolRuntime, readConfigFile, hookDirectory, titleDirectory, shellDirectory, descriptionDirectory } = await createHarness({
      settings: { agentControlToolEnabled: false, agentScheduleToolEnabled: false, agentWebToolEnabled: false, agentKnowledgeToolEnabled: false, agentRenderToolEnabled: false, agentSecretToolEnabled: false },
    });
    await runtime.buildManagedChildEnv();

    current.settings = { agentControlToolEnabled: false, agentScheduleToolEnabled: false, agentWebToolEnabled: true, agentKnowledgeToolEnabled: false, agentRenderToolEnabled: false, agentSecretToolEnabled: false };
    await runtime.refreshManagedConfigFile();

    expect((await readConfigFile()).plugins).toEqual(['-opencode.browser', '-opencode.tool.codemode-agents', path.join(dataDir, 'agent-tool', 'openchamber-agent-tool'), hookDirectory, titleDirectory, shellDirectory, descriptionDirectory]);
    expect(agentToolRuntime.materializePlugin.mock.lastCall?.[0]).toEqual({
      includeControl: false,
      includeSchedule: false,
      includeWeb: true,
      includeMemory: false,
      includeKnowledge: false,
      includeNotify: false,
      includeRender: false,
      includeShare: false,
      includeImage: false,
      includeSecret: false,
      includeUsage: false,
      includeTerminal: false,
      includeActions: false,
      includeWorkflow: false,
    });
  });

  it('offers sharing on the render tool unless enterprise mode has no pinned relay, and rewrites it when that changes', async () => {
    const saved = { mode: process.env.OPENCHAMBER_ENTERPRISE_MODE, relay: process.env.OPENCHAMBER_RELAY_URL };
    try {
      process.env.OPENCHAMBER_ENTERPRISE_MODE = '';
      const { runtime, agentToolRuntime } = await createHarness({ settings: {} });
      await runtime.buildManagedChildEnv();
      expect(agentToolRuntime.materializePlugin.mock.lastCall?.[0]).toMatchObject({ includeRender: true, includeShare: true });

      process.env.OPENCHAMBER_ENTERPRISE_MODE = '1';
      process.env.OPENCHAMBER_RELAY_URL = '';
      await runtime.refreshManagedConfigFile();
      expect(agentToolRuntime.materializePlugin.mock.lastCall?.[0]).toMatchObject({ includeRender: true, includeShare: false });

      process.env.OPENCHAMBER_RELAY_URL = 'wss://relay.acme.test/ws';
      await runtime.refreshManagedConfigFile();
      expect(agentToolRuntime.materializePlugin.mock.lastCall?.[0]).toMatchObject({ includeShare: true });
    } finally {
      process.env.OPENCHAMBER_ENTERPRISE_MODE = saved.mode ?? '';
      process.env.OPENCHAMBER_RELAY_URL = saved.relay ?? '';
    }
  });

  it('injects the image tool only when it is switched on, and then disables OpenCode\'s own', async () => {
    const { runtime, current, agentToolRuntime, readConfigFile } = await createHarness({ settings: {} });

    await runtime.buildManagedChildEnv();
    expect(agentToolRuntime.materializePlugin.mock.lastCall?.[0]).toMatchObject({ includeImage: false });
    expect((await readConfigFile()).plugins).not.toContain('-opencode.tool.image-generate');

    current.settings = { agentImageToolEnabled: true };
    await runtime.refreshManagedConfigFile();
    expect(agentToolRuntime.materializePlugin.mock.lastCall?.[0]).toMatchObject({ includeImage: true });
    expect((await readConfigFile()).plugins.slice(0, 3)).toEqual(['-opencode.browser', '-opencode.tool.codemode-agents', '-opencode.tool.image-generate']);
  });

  it("disables OpenCode's own automations while the schedule or the openchamber tool is on", async () => {
    const { runtime, current, readConfigFile } = await createHarness({ settings: {} });

    await runtime.buildManagedChildEnv();
    expect((await readConfigFile()).plugins).toContain('-opencode.tool.automation');

    current.settings = { agentScheduleToolEnabled: false };
    await runtime.refreshManagedConfigFile();
    expect((await readConfigFile()).plugins).toContain('-opencode.tool.automation');

    current.settings = { agentControlToolEnabled: false };
    await runtime.refreshManagedConfigFile();
    expect((await readConfigFile()).plugins).toContain('-opencode.tool.automation');

    current.settings = { agentScheduleToolEnabled: false, agentControlToolEnabled: false };
    await runtime.refreshManagedConfigFile();
    expect((await readConfigFile()).plugins).not.toContain('-opencode.tool.automation');
  });

  it('injects the knowledge tool by default and leaves it out once switched off', async () => {
    const { runtime, current, agentToolRuntime } = await createHarness({ settings: {} });

    await runtime.buildManagedChildEnv();
    expect(agentToolRuntime.materializePlugin.mock.lastCall?.[0]).toMatchObject({ includeKnowledge: true });

    current.settings = { agentKnowledgeToolEnabled: false };
    await runtime.refreshManagedConfigFile();
    expect(agentToolRuntime.materializePlugin.mock.lastCall?.[0]).toMatchObject({ includeKnowledge: false });
  });

  it('injects the schedule tool by default and leaves it out once switched off', async () => {
    const { runtime, current, agentToolRuntime } = await createHarness({ settings: {} });

    await runtime.buildManagedChildEnv();
    expect(agentToolRuntime.materializePlugin.mock.lastCall?.[0]).toMatchObject({ includeSchedule: true });

    current.settings = { agentScheduleToolEnabled: false };
    await runtime.refreshManagedConfigFile();
    expect(agentToolRuntime.materializePlugin.mock.lastCall?.[0]).toMatchObject({ includeControl: true, includeSchedule: false });
  });

  it('injects the render tool by default and leaves it out once switched off', async () => {
    const { runtime, current, agentToolRuntime } = await createHarness({ settings: {} });

    await runtime.buildManagedChildEnv();
    expect(agentToolRuntime.materializePlugin.mock.lastCall?.[0]).toMatchObject({ includeRender: true });

    current.settings = { agentRenderToolEnabled: false };
    await runtime.refreshManagedConfigFile();
    expect(agentToolRuntime.materializePlugin.mock.lastCall?.[0]).toMatchObject({ includeRender: false });
  });

  it('injects the notify tool only when it is switched on', async () => {
    const { runtime, agentToolRuntime } = await createHarness({
      settings: { agentControlToolEnabled: false, agentScheduleToolEnabled: false, agentWebToolEnabled: false, agentKnowledgeToolEnabled: false, agentRenderToolEnabled: false, agentSecretToolEnabled: false, agentNotifyToolEnabled: true },
    });

    await runtime.buildManagedChildEnv();

    expect(agentToolRuntime.materializePlugin.mock.lastCall?.[0]).toEqual({
      includeControl: false,
      includeSchedule: false,
      includeWeb: false,
      includeMemory: false,
      includeKnowledge: false,
      includeNotify: true,
      includeRender: false,
      includeShare: false,
      includeImage: false,
      includeSecret: false,
      includeUsage: false,
      includeTerminal: false,
      includeActions: false,
      includeWorkflow: false,
    });
  });

  it('injects the usage tool only when it is switched on, also as the only tool', async () => {
    const off = await createHarness({ settings: {} });
    await off.runtime.buildManagedChildEnv();
    expect(off.agentToolRuntime.materializePlugin.mock.lastCall?.[0]).toMatchObject({ includeUsage: false });

    const { runtime, agentToolRuntime } = await createHarness({
      settings: { agentControlToolEnabled: false, agentScheduleToolEnabled: false, agentWebToolEnabled: false, agentKnowledgeToolEnabled: false, agentRenderToolEnabled: false, agentSecretToolEnabled: false, agentUsageToolEnabled: true },
    });
    await runtime.buildManagedChildEnv();

    expect(agentToolRuntime.materializePlugin.mock.lastCall?.[0]).toEqual({
      includeControl: false,
      includeSchedule: false,
      includeWeb: false,
      includeMemory: false,
      includeKnowledge: false,
      includeNotify: false,
      includeRender: false,
      includeShare: false,
      includeImage: false,
      includeSecret: false,
      includeUsage: true,
      includeTerminal: false,
      includeActions: false,
      includeWorkflow: false,
    });
  });

  it('injects the terminal tool only when it is switched on, also as the only tool', async () => {
    const off = await createHarness({ settings: {} });
    await off.runtime.buildManagedChildEnv();
    expect(off.agentToolRuntime.materializePlugin.mock.lastCall?.[0]).toMatchObject({ includeTerminal: false });

    const { runtime, agentToolRuntime } = await createHarness({
      settings: { agentControlToolEnabled: false, agentScheduleToolEnabled: false, agentWebToolEnabled: false, agentKnowledgeToolEnabled: false, agentRenderToolEnabled: false, agentSecretToolEnabled: false, agentTerminalToolEnabled: true },
    });
    await runtime.buildManagedChildEnv();

    expect(agentToolRuntime.materializePlugin.mock.lastCall?.[0]).toMatchObject({ includeTerminal: true });
  });

  it('injects the project actions tool only when it is switched on, also as the only tool', async () => {
    const off = await createHarness({ settings: {} });
    await off.runtime.buildManagedChildEnv();
    expect(off.agentToolRuntime.materializePlugin.mock.lastCall?.[0]).toMatchObject({ includeActions: false });

    const { runtime, agentToolRuntime } = await createHarness({
      settings: { agentControlToolEnabled: false, agentScheduleToolEnabled: false, agentWebToolEnabled: false, agentKnowledgeToolEnabled: false, agentRenderToolEnabled: false, agentSecretToolEnabled: false, agentActionsToolEnabled: true },
    });
    await runtime.buildManagedChildEnv();

    expect(agentToolRuntime.materializePlugin.mock.lastCall?.[0]).toMatchObject({ includeActions: true });
  });

  it('leaves a config file the user owns alone and still rewrites the plugin on a tool switch', async () => {
    const { dataDir, runtime, current, titleDirectory, shellDirectory, descriptionDirectory, hookDirectory } = await createHarness({
      settings: {},
      env: { OPENCODE_CONFIG: '/home/user/opencode.json', OPENCODE_CONFIG_CONTENT: '{"model":"test/model"}' },
    });

    const childEnv = await runtime.buildManagedChildEnv();

    expect(childEnv.OPENCODE_CONFIG).toBeUndefined();
    expect(JSON.parse(childEnv.OPENCODE_CONFIG_CONTENT)).toEqual({
      model: 'test/model',
      plugins: ['-opencode.browser', '-opencode.tool.codemode-agents', '-opencode.tool.automation', path.join(dataDir, 'agent-tool', 'openchamber-agent-tool'), hookDirectory, titleDirectory, shellDirectory, descriptionDirectory],
      skills: [path.join(dataDir, 'skills')],
      commands: { 'new-extension': expect.any(Object) },
      // The content cannot change later, so it denies the gated tools a switch may add.
      permissions: [
        { action: 'openchamber_workflow_answer', resource: '*', effect: 'deny' },
        { action: 'openchamber_report', resource: '*', effect: 'deny' },
      ],
    });

    current.settings = { agentWorkflowToolEnabled: true };
    expect(await runtime.refreshManagedConfigFile()).toEqual({ updated: false, reason: 'external-config' });

    const flags = JSON.parse(await fs.readFile(path.join(dataDir, 'agent-tool', 'openchamber-agent-tool', 'flags.json'), 'utf8'));
    expect(flags.includeWorkflow).toBe(true);
    await expect(fs.stat(path.join(dataDir, MANAGED_CONFIG_FILE_NAME))).rejects.toThrow();
  });

  it('leaves no temp file behind and never publishes a partial list', async () => {
    const { dataDir, runtime } = await createHarness({ settings: {} });

    await runtime.buildManagedChildEnv();
    await runtime.refreshManagedConfigFile();

    const entries = await fs.readdir(dataDir);
    expect(entries.filter((entry) => entry.includes('.tmp-'))).toEqual([]);
    expect(entries).toContain(MANAGED_CONFIG_FILE_NAME);
  });

  it('injects the memory tool only once the user turns it on', async () => {
    const toolsOff = { agentControlToolEnabled: false, agentScheduleToolEnabled: false, agentWebToolEnabled: false, agentKnowledgeToolEnabled: false, agentRenderToolEnabled: false, agentSecretToolEnabled: false };
    const unset = await createHarness({ settings: toolsOff });
    await unset.runtime.buildManagedChildEnv();
    expect(unset.agentToolRuntime.materializePlugin).not.toHaveBeenCalled();

    const on = await createHarness({ settings: { ...toolsOff, agentMemoryToolEnabled: true } });
    await on.runtime.buildManagedChildEnv();
    expect(on.agentToolRuntime.materializePlugin.mock.lastCall?.[0]).toMatchObject({ includeMemory: true });
  });

  it('injects the workflow tool only once the user turns it on', async () => {
    const toolsOff = { agentControlToolEnabled: false, agentScheduleToolEnabled: false, agentWebToolEnabled: false, agentKnowledgeToolEnabled: false, agentRenderToolEnabled: false, agentSecretToolEnabled: false };
    const unset = await createHarness({ settings: toolsOff });
    await unset.runtime.buildManagedChildEnv();
    expect(unset.agentToolRuntime.materializePlugin).not.toHaveBeenCalled();

    const present = await createHarness({ settings: { ...toolsOff, agentWorkflowToolEnabled: true } });
    await present.runtime.buildManagedChildEnv();
    expect(present.agentToolRuntime.materializePlugin.mock.lastCall?.[0]).toMatchObject({ includeWorkflow: true });
    // The answer tool is denied everywhere; a workflow agent's session allows it.
    expect((await present.readConfigFile()).permissions).toEqual([{ action: 'openchamber_workflow_answer', resource: '*', effect: 'deny' }]);

    present.current.settings = { ...toolsOff, agentWorkflowToolEnabled: false };
    await present.runtime.refreshManagedConfigFile();
    expect((await present.readConfigFile()).plugins).toEqual(['-opencode.browser', '-opencode.tool.codemode-agents', present.hookDirectory, present.titleDirectory, present.shellDirectory, present.descriptionDirectory]);
  });

  it('denies the plugins switched off in OpenChamber, without touching the plugin list', async () => {
    const { runtime, readConfigFile, titleDirectory, shellDirectory, descriptionDirectory, hookDirectory, agentToolRuntime } = await createHarness({
      settings: {},
      readPluginDenials: () => [DENIAL],
    });

    await runtime.buildManagedChildEnv();

    expect(await readConfigFile()).toMatchObject({
      plugins: ['-opencode.browser', '-opencode.tool.codemode-agents', '-opencode.tool.automation', agentToolRuntime.pluginDirectory, hookDirectory, titleDirectory, shellDirectory, descriptionDirectory],
      policies: [DENIAL],
    });
  });

  it('appends the same denials to OPENCODE_CONFIG_CONTENT', async () => {
    const { runtime, titleDirectory, shellDirectory, descriptionDirectory, hookDirectory, agentToolRuntime } = await createHarness({
      settings: {},
      env: { OPENCODE_CONFIG: '/home/user/opencode.json', OPENCODE_CONFIG_CONTENT: '{"model":"test/model"}' },
      readPluginDenials: () => [DENIAL],
    });

    const childEnv = await runtime.buildManagedChildEnv();

    expect(JSON.parse(childEnv.OPENCODE_CONFIG_CONTENT)).toMatchObject({
      model: 'test/model',
      plugins: ['-opencode.browser', '-opencode.tool.codemode-agents', '-opencode.tool.automation', agentToolRuntime.pluginDirectory, hookDirectory, titleDirectory, shellDirectory, descriptionDirectory],
      policies: [DENIAL],
    });
  });
});
