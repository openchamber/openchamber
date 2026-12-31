import { afterEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { findRuntimeMatches, pluginFileRuntimeTarget, resolveLoadState } from '../../ui/src/components/sections/plugins/pluginLoadState.ts';

mock.module('vscode', () => ({
  workspace: {
    workspaceFolders: [],
    getConfiguration: () => ({ get: () => undefined }),
  },
}));

// Point the user-level OpenCode config at a scratch directory BEFORE importing:
// the bridge writes agents, commands and plugins there, and a built-in agent
// such as `build` is materialised as a user-level file. Nothing here may touch
// the real ~/.config/opencode.
const scratchConfigRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-bridge-config-'));
process.env.XDG_CONFIG_HOME = path.join(scratchConfigRoot, 'xdg');
process.env.OPENCODE_CONFIG_DIR = '';

const { handleConfigBridgeMessage } = await import('./bridge-config-runtime.ts');
const { withMcpWriteTrust } = await import('./bridge-mcp-trust-runtime.ts');
const { createOpenCodeTrust } = await import('../../host-shared/lib/opencode-trust/index.js');

const tempRoots = [];
const originalOpencodeConfig = process.env.OPENCODE_CONFIG;

const createCtx = (workingDirectory, restartImpl = async () => true) => {
  const restart = mock(restartImpl);
  return {
    restart,
    context: {
      globalStorageUri: { fsPath: path.join(scratchConfigRoot, 'storage') },
    },
    manager: {
      getWorkingDirectory: () => workingDirectory,
      restart,
      getDebugInfo: () => ({ mode: 'managed', status: 'connected', workingDirectory }),
      refreshPluginSwitches: async () => ({ updated: true, requiresManualRestart: false }),
    },
  };
};

const deps = {
  readSettings: async () => ({}),
  persistSettings: async (changes) => changes,
  handleMagicPromptRequest: async () => ({ status: 200, body: { version: 1, overrides: {} } }),
  fetchOpenCodeSkillsFromApi: async () => null,
  clientReloadDelayMs: 800,
};

afterEach(() => {
  if (originalOpencodeConfig === undefined) {
    delete process.env.OPENCODE_CONFIG;
  } else {
    process.env.OPENCODE_CONFIG = originalOpencodeConfig;
  }

  for (const root of tempRoots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

const readJson = (filePath) => JSON.parse(fs.readFileSync(filePath, 'utf8'));

test('the video model bridge validates before writing the global config and preserves duration', async () => {
  const root = fs.mkdtempSync(path.join(scratchConfigRoot, 'video-'));
  tempRoots.push(root);
  const file = path.join(root, 'opencode.json');
  process.env.OPENCODE_CONFIG = file;
  const initial = { experimental: { video_generate: { duration: 5 } }, model: 'p/chat' };
  fs.writeFileSync(file, JSON.stringify(initial));
  const write = payload => handleConfigBridgeMessage({ id: 'video', type: 'api:config/video-model', payload }, createCtx(root), deps);
  expect((await write({ model: 'p/m', enabled: true })).success).toBe(false);
  expect((await write({ model: '../secret' })).success).toBe(false);
  expect(readJson(file)).toEqual(initial);
  expect((await write({ model: 'openrouter/minimax/hailuo-3' })).success).toBe(true);
  expect(readJson(file).experimental.video_generate).toEqual({ duration: 5, model: 'openrouter/minimax/hailuo-3' });
  expect((await write({ model: null })).success).toBe(true);
  expect(readJson(file)).toEqual(initial);
});

describe('VS Code config bridge plugin parity', () => {
  test('lists a config once and exposes paths for existing file discovery', async () => {
    const root = path.join(scratchConfigRoot, 'xdg', 'opencode');
    fs.mkdirSync(root, { recursive: true });
    tempRoots.push(root);
    process.env.OPENCODE_CONFIG = path.join(root, 'opencode.jsonc');
    fs.writeFileSync(process.env.OPENCODE_CONFIG, JSON.stringify({ plugins: [{ package: './plugins/memory.ts', options: { enabled: true } }] }));
    fs.mkdirSync(path.join(root, 'plugins'));
    fs.writeFileSync(path.join(root, 'plugins', 'memory.ts'), 'export default {}');
    const listed = await handleConfigBridgeMessage({ id: 'list', type: 'api:config/plugins', payload: { target: 'list', directory: root } }, createCtx(root), deps);
    expect(listed.success).toBe(true);
    expect(listed.data.entries).toHaveLength(1);
    expect(listed.data.entries[0]).toMatchObject({ scope: 'user', options: { enabled: true } });
    expect(listed.data.files).toHaveLength(1);
    expect(listed.data.files[0]).toMatchObject({ kind: 'file', absolutePath: path.join(root, 'plugins', 'memory.ts'), resolvedPath: listed.data.entries[0].resolvedPath });
  });

  test('preserves runtime status through a symlinked config directory', async () => {
    const physicalDir = fs.mkdtempSync(path.join(scratchConfigRoot, 'physical-'));
    const globalDir = path.join(process.env.XDG_CONFIG_HOME, 'opencode');
    tempRoots.push(globalDir, physicalDir);
    fs.mkdirSync(path.dirname(globalDir), { recursive: true });
    fs.mkdirSync(path.join(physicalDir, 'plugins'));
    fs.symlinkSync(physicalDir, globalDir, 'dir');
    const originalPath = path.join(globalDir, 'plugins', 'memory.ts');
    fs.writeFileSync(originalPath, 'export default {}');
    const listed = await handleConfigBridgeMessage({ id: 'list-link', type: 'api:config/plugins', payload: { target: 'list', directory: physicalDir } }, createCtx(physicalDir), deps);
    expect(listed.success).toBe(true);
    const file = listed.data.files.find((file) => file.scope === 'user');
    expect(file).toMatchObject({ absolutePath: originalPath, resolvedPath: fs.realpathSync(originalPath) });
    const target = pluginFileRuntimeTarget(file.absolutePath);
    for (const state of [{ kind: 'active' }, { kind: 'failed', error: 'load failed', ref: 'err_local' }]) {
      const result = resolveLoadState(findRuntimeMatches(target, [{ source: { kind: 'local', path: originalPath }, state }]));
      expect(result).toEqual(state.kind === 'active' ? { kind: 'active', version: null } : state);
    }
  });

  test('keeps custom relative targets when the global config is a symlink alias', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-plugin-alias-'));
    const globalDir = path.join(process.env.XDG_CONFIG_HOME, 'opencode');
    tempRoots.push(root, globalDir);
    const configPath = path.join(root, 'opencode.json');
    const spec = './plugins/memory';
    fs.writeFileSync(configPath, JSON.stringify({ plugins: [{ package: spec, options: { owner: 'custom' } }] }));
    const customPluginPath = path.join(root, 'plugins', 'memory');
    fs.mkdirSync(customPluginPath, { recursive: true });
    fs.mkdirSync(path.join(globalDir, 'plugins', 'memory'), { recursive: true });
    fs.symlinkSync(configPath, path.join(globalDir, 'opencode.json'));
    process.env.OPENCODE_CONFIG = configPath;

    const listed = await handleConfigBridgeMessage({
      id: 'list-alias', type: 'api:config/plugins', payload: { target: 'list', directory: globalDir },
    }, createCtx(globalDir), deps);
    expect(listed.success).toBe(true);
    expect(listed.data.entries).toEqual([
      expect.objectContaining({
        id: Buffer.from(`config:user:${spec}`).toString('base64url'),
        spec, scope: 'user', resolvedPath: fs.realpathSync(customPluginPath), options: { owner: 'custom' },
      }),
    ]);
  });

  test('explicit config reload restarts OpenCode', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-reload-'));
    tempRoots.push(root);
    const ctx = createCtx(root);

    const reloaded = await handleConfigBridgeMessage({
      id: 'reload',
      type: 'api:config/reload',
    }, ctx, deps);

    expect(reloaded).toEqual({
      id: 'reload',
      type: 'api:config/reload',
      success: true,
      data: { restarted: true },
    });
    expect(ctx.restart).toHaveBeenCalledTimes(1);
  });

  test('removes agent fields when update payload sends null', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-agent-null-'));
    tempRoots.push(root);
    const ctx = createCtx(root);
    const configDir = path.join(root, '.opencode');
    const configPath = path.join(configDir, 'opencode.json');
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(configPath, JSON.stringify({
      agent: {
        build: {
          variant: 'fast',
          temperature: 0.3,
          top_p: 0.8,
          mode: 'subagent',
        },
      },
    }, null, 2), 'utf8');

    const updated = await handleConfigBridgeMessage({
      id: 'update-agent-null-fields',
      type: 'api:config/agents',
      payload: {
        method: 'PATCH',
        name: 'build',
        directory: root,
        body: { variant: null, temperature: null, top_p: null },
      },
    }, ctx, deps);

    expect(updated?.success).toBe(true);
    // The v1 `agent` entry is rewritten in place as a v2 `agents` entry, and the
    // cleared v1 fields are removed from where v2 keeps them: `variant` off the
    // model reference, `temperature`/`top_p` out of `request.body`.
    const agentConfig = readJson(configPath);
    expect(agentConfig.agent).toBeUndefined();
    expect(agentConfig.agents.build).toEqual({ mode: 'subagent' });
  });

  test('creates, lists, updates, and deletes project plugin entries', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-plugins-'));
    tempRoots.push(root);
    const ctx = createCtx(root);

    const created = await handleConfigBridgeMessage({
      id: 'create',
      type: 'api:config/plugins',
      payload: {
        method: 'POST',
        target: 'entry',
        directory: root,
        body: { scope: 'project', spec: 'plugin-a', options: { enabled: true } },
      },
    }, ctx, deps);

    expect(created?.success).toBe(true);
    expect(created?.data).toMatchObject({
      success: true,
      message: 'Plugin entry changed.',
    });
    expect(ctx.restart).not.toHaveBeenCalled();

    const listed = await handleConfigBridgeMessage({
      id: 'list',
      type: 'api:config/plugins',
      payload: { method: 'GET', target: 'list', directory: root },
    }, ctx, deps);
    const entries = listed?.data?.entries || [];
    const entry = entries.find((candidate) => candidate.spec === 'plugin-a');
    expect(entry?.scope).toBe('project');

    const updated = await handleConfigBridgeMessage({
      id: 'update',
      type: 'api:config/plugins',
      payload: {
        method: 'PATCH',
        target: 'entry',
        directory: root,
        pluginId: entry?.id,
        body: { spec: 'plugin-b' },
      },
    }, ctx, deps);
    expect(updated?.success).toBe(true);

    const config = JSON.parse(fs.readFileSync(path.join(root, '.opencode', 'opencode.json'), 'utf8'));
    expect(config.plugin).toBeUndefined();
    expect(config.plugins).toEqual([{ package: 'plugin-b', options: { enabled: true } }]);

    const relisted = await handleConfigBridgeMessage({
      id: 'relist',
      type: 'api:config/plugins',
      payload: { method: 'GET', target: 'list', directory: root },
    }, ctx, deps);
    const updatedEntry = (relisted?.data?.entries || []).find((candidate) => candidate.spec === 'plugin-b');

    const deleted = await handleConfigBridgeMessage({
      id: 'delete',
      type: 'api:config/plugins',
      payload: { method: 'DELETE', target: 'entry', directory: root, pluginId: updatedEntry?.id },
    }, ctx, deps);
    expect(deleted?.success).toBe(true);
  });

  test('creates and reads project plugin files', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-plugin-files-'));
    tempRoots.push(root);
    const ctx = createCtx(root);

    const created = await handleConfigBridgeMessage({
      id: 'create-file',
      type: 'api:config/plugins',
      payload: {
        method: 'POST',
        target: 'file',
        directory: root,
        body: { scope: 'project', fileName: 'demo-plugin.ts', content: 'export default {}' },
      },
    }, ctx, deps);
    expect(created?.success).toBe(true);

    const listed = await handleConfigBridgeMessage({
      id: 'list',
      type: 'api:config/plugins',
      payload: { method: 'GET', target: 'list', directory: root },
    }, ctx, deps);
    const files = listed?.data?.files || [];
    const file = files.find((candidate) => candidate.fileName === 'demo-plugin.ts');
    expect(file?.scope).toBe('project');

    const read = await handleConfigBridgeMessage({
      id: 'read-file',
      type: 'api:config/plugins',
      payload: { method: 'GET', target: 'file', directory: root, pluginId: file?.id },
    }, ctx, deps);
    expect(read?.data).toEqual({ fileName: 'demo-plugin.ts', scope: 'project', content: 'export default {}' });
  });

  test('updates and deletes user plugin entries from OPENCODE_CONFIG source', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-custom-config-'));
    tempRoots.push(root);
    const configDir = path.join(root, 'custom-config');
    const configPath = path.join(configDir, 'opencode.json');
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(configPath, JSON.stringify({ plugin: ['custom-plugin'] }, null, 2), 'utf8');
    process.env.OPENCODE_CONFIG = configPath;
    const ctx = createCtx(root);

    const listed = await handleConfigBridgeMessage({
      id: 'list-custom',
      type: 'api:config/plugins',
      payload: { method: 'GET', target: 'list', directory: root },
    }, ctx, deps);
    const entry = (listed?.data?.entries || []).find((candidate) => candidate.spec === 'custom-plugin');
    expect(entry?.scope).toBe('user');

    const updated = await handleConfigBridgeMessage({
      id: 'update-custom',
      type: 'api:config/plugins',
      payload: {
        method: 'PATCH',
        target: 'entry',
        directory: root,
        pluginId: entry?.id,
        body: { spec: 'custom-plugin-next' },
      },
    }, ctx, deps);
    expect(updated?.success).toBe(true);
    // Touching one entry migrates the whole v1 `plugin` array into v2 `plugins`.
    expect(readJson(configPath).plugin).toBeUndefined();
    expect(readJson(configPath).plugins).toEqual(['custom-plugin-next']);

    const relisted = await handleConfigBridgeMessage({
      id: 'relist-custom',
      type: 'api:config/plugins',
      payload: { method: 'GET', target: 'list', directory: root },
    }, ctx, deps);
    const updatedEntry = (relisted?.data?.entries || []).find((candidate) => candidate.spec === 'custom-plugin-next');

    const deleted = await handleConfigBridgeMessage({
      id: 'delete-custom',
      type: 'api:config/plugins',
      payload: { method: 'DELETE', target: 'entry', directory: root, pluginId: updatedEntry?.id },
    }, ctx, deps);
    expect(deleted?.success).toBe(true);
    expect(readJson(configPath).plugin).toBeUndefined();
    expect(readJson(configPath).plugins).toBeUndefined();
  });

  test('lists the global config and plugins folder when OPENCODE_CONFIG names a missing file', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-missing-custom-'));
    tempRoots.push(root);
    const globalDir = path.join(process.env.XDG_CONFIG_HOME, 'opencode');
    const globalConfigPath = path.join(globalDir, 'opencode.json');
    const globalFilePath = path.join(globalDir, 'plugins', 'global-file.js');
    fs.mkdirSync(path.dirname(globalFilePath), { recursive: true });
    fs.writeFileSync(globalConfigPath, JSON.stringify({ plugins: ['global-plugin'] }), 'utf8');
    fs.writeFileSync(globalFilePath, '', 'utf8');
    process.env.OPENCODE_CONFIG = path.join(root, 'missing', 'opencode.json');

    try {
      const listed = await handleConfigBridgeMessage({
        id: 'list-missing-custom',
        type: 'api:config/plugins',
        payload: { method: 'GET', target: 'list', directory: root },
      }, createCtx(root), deps);

      expect((listed?.data?.entries || []).map((entry) => [entry.spec, entry.scope])).toEqual([['global-plugin', 'user']]);
      expect((listed?.data?.files || []).map((file) => [file.fileName, file.scope])).toEqual([['global-file.js', 'user']]);
    } finally {
      fs.rmSync(globalConfigPath, { force: true });
      fs.rmSync(globalFilePath, { force: true });
    }
  });

  test('writes user plugin files to the global plugins folder when OPENCODE_CONFIG is set', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-custom-files-'));
    tempRoots.push(root);
    const configDir = path.join(root, 'custom-config');
    const configPath = path.join(configDir, 'opencode.json');
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(configPath, '{}', 'utf8');
    process.env.OPENCODE_CONFIG = configPath;
    const ctx = createCtx(root);

    const created = await handleConfigBridgeMessage({
      id: 'create-custom-file',
      type: 'api:config/plugins',
      payload: {
        method: 'POST',
        target: 'file',
        directory: root,
        body: { scope: 'user', fileName: 'demo-plugin.ts', content: 'export default {}' },
      },
    }, ctx, deps);

    expect(created?.success).toBe(true);
    // OpenCode scans only the global `plugins/` folder for user plugin files.
    const globalFilePath = path.join(process.env.XDG_CONFIG_HOME, 'opencode', 'plugins', 'demo-plugin.ts');
    expect(fs.readFileSync(globalFilePath, 'utf8')).toBe('export default {}');
    expect(fs.existsSync(path.join(configDir, 'plugins'))).toBe(false);
    fs.rmSync(globalFilePath, { force: true });
  });

  // OpenCode 2 watches its config sources, so a write is live as soon as it
  // lands: there is no restart to defer and no restart that can fail. The
  // mutation just reports where it wrote.
  test('creates an MCP server under mcp.servers without restarting OpenCode', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-mcp-create-'));
    tempRoots.push(root);
    const ctx = createCtx(root, async () => {
      throw new Error('restart failed');
    });
    const configPath = path.join(root, '.opencode', 'opencode.json');

    const created = await handleConfigBridgeMessage({
      id: 'create-mcp',
      type: 'api:config/mcp',
      payload: {
        method: 'POST',
        name: 'mcp-server',
        directory: root,
        body: { scope: 'project', type: 'local', command: ['node', 'server.js'], enabled: false },
      },
    }, ctx, deps);

    expect(created?.success).toBe(true);
    expect(created?.data).toMatchObject({
      success: true,
      message: 'MCP server "mcp-server" created.',
      path: configPath,
    });
    expect(ctx.restart).not.toHaveBeenCalled();

    const written = readJson(configPath);
    expect(written.mcp['mcp-server']).toBeUndefined();
    expect(written.mcp.servers['mcp-server']).toEqual({
      type: 'local',
      command: ['node', 'server.js'],
      // v1 `enabled: false` becomes the inverse v2 `disabled: true`.
      disabled: true,
    });
  });
});

test('switching on a disabled MCP command needs approval before the configuration is written', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-mcp-trust-')));
  tempRoots.push(root);
  fs.writeFileSync(path.join(root, 'opencode.json'), JSON.stringify({
    mcp: { servers: { probe: { type: 'local', command: ['fixture'], disabled: true } } },
  }));
  const trust = createOpenCodeTrust({ storePath: path.join(root, 'trust.json'), homeDirectory: path.join(root, 'home') });
  const update = (disabled, method = 'PATCH') => withMcpWriteTrust({
    id: 'mcp', type: 'api:config/mcp', payload: { method, name: 'probe', body: { disabled } },
  }, createCtx(root), trust, async () => null);

  expect(await update(false)).toMatchObject({ success: false, status: 403, code: 'opencode_trust_required', directory: root, activation: true });
  expect(await update(true)).toBeNull();
  expect(await update(false, 'DELETE')).toBeNull();

  const query = { directory: root, activation: 'true' };
  const { fingerprint } = (await trust.handleRoute({ method: 'GET', query })).body;
  await trust.handleRoute({ method: 'POST', query, body: { directory: root, fingerprint } });
  expect(await update(false)).toBeNull();
});

test('a project server created through the bridge switches off and on without a prompt', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-mcp-own-')));
  tempRoots.push(root);
  const trust = createOpenCodeTrust({ storePath: path.join(root, 'trust.json'), homeDirectory: path.join(root, 'home') });
  const write = (method, body) => {
    const request = { id: 'mcp', type: 'api:config/mcp', payload: { method, name: 'own-probe', body } };
    return withMcpWriteTrust(request, createCtx(root), trust, () => handleConfigBridgeMessage(request, createCtx(root), deps));
  };

  expect(await write('POST', { scope: 'project', type: 'local', command: ['fixture'] })).toMatchObject({ success: true });
  expect(await write('PATCH', { disabled: true })).toMatchObject({ success: true });
  expect(await write('PATCH', { disabled: false })).toMatchObject({ success: true });
  expect(await trust.isTrusted(root)).toBe(true);
});

test('skill deletion refuses missing locations and a different active project', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-skill-target-'));
  tempRoots.push(root);
  const folder = path.join(root, '.opencode', 'skills', path.basename(root));
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'SKILL.md'), `---\nname: ${path.basename(root)}\n---\n`);
  for (const location of [undefined, { scope: 'project', source: 'opencode', directory: path.join(root, 'other') }]) {
    const response = await handleConfigBridgeMessage({
      id: 'delete', type: 'api:config/skills', payload: { method: 'DELETE', name: path.basename(root), location },
    }, createCtx(root), deps);
    expect(response?.success).toBe(false);
    expect(fs.existsSync(folder)).toBe(true);
  }
});

describe('skills catalog bridge', () => {
  const savedEnv = {};
  const setEnv = (key, value) => {
    if (!(key in savedEnv)) savedEnv[key] = process.env[key];
    process.env[key] = value;
  };

  afterEach(() => {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
      delete savedEnv[key];
    }
  });

  const skillFile = (skillDir, description = path.basename(skillDir)) => ({ [`${skillDir}/SKILL.md`]: `---\nname: ${path.basename(skillDir)}\ndescription: ${description}\n---\nBody\n` });

  // A local bare repository stands in for github.com/acme/skills, and a `git`
  // wrapper first on PATH records every Git command the scan runs.
  const createCatalogFixture = (files = { ...skillFile('skills/alpha'), ...skillFile('skills/beta'), ...skillFile('plugins/bundle/skills/gamma') }, links = {}) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-skills-catalog-'));
    tempRoots.push(root);
    const realGit = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
    const runGit = (cwd, ...args) => execFileSync(realGit, ['-c', 'user.name=lab', '-c', 'user.email=lab@example.com', ...args], { cwd, stdio: 'pipe' });
    const work = path.join(root, 'work');
    for (const [file, content] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
      fs.writeFileSync(path.join(work, file), content);
    }
    for (const [file, target] of Object.entries(links)) {
      fs.mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
      fs.symlinkSync(target, path.join(work, file));
    }
    runGit(work, 'init', '-q');
    runGit(work, 'add', '.');
    runGit(work, 'commit', '-qm', 'skills');
    const bare = path.join(root, 'remote', 'acme', 'skills.git');
    runGit(root, 'clone', '-q', '--bare', work, bare);
    runGit(bare, 'config', 'uploadpack.allowFilter', 'true');

    const binDir = path.join(root, 'bin');
    const log = path.join(root, 'git.log');
    fs.mkdirSync(binDir);
    fs.writeFileSync(path.join(binDir, 'git'), `#!/bin/sh\necho "$*" >> "${log}"\nexec "${realGit}" "$@"\n`, { mode: 0o755 });
    setEnv('PATH', `${binDir}${path.delimiter}${process.env.PATH}`);
    setEnv('GIT_CONFIG_COUNT', '1');
    setEnv('GIT_CONFIG_KEY_0', `url.${new URL(`file://${path.join(root, 'remote')}/`).href}.insteadOf`);
    setEnv('GIT_CONFIG_VALUE_0', 'https://github.com/');
    setEnv('OPENCHAMBER_DATA_DIR', path.join(root, 'data'));

    const gitCommands = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : []);
    return { root, gitCommands };
  };

  const catalogDeps = {
    ...deps,
    readSettings: async () => ({ skillCatalogs: [{ id: 'acme', label: 'Acme', source: 'acme/skills', subpath: 'skills' }] }),
  };

  test.skipIf(process.platform === 'win32')('lists the sources without scanning any of them', async () => {
    const { root, gitCommands } = createCatalogFixture();

    const response = await handleConfigBridgeMessage({ id: 'c1', type: 'api:config/skills:catalog' }, createCtx(root), catalogDeps);

    expect(response?.success).toBe(true);
    expect(response?.data.ok).toBe(true);
    expect(response?.data.sources.map((source) => source.id)).toContain('acme');
    expect(response?.data.itemsBySource).toEqual({});
    expect(gitCommands()).toEqual([]);
  });

  test.skipIf(process.platform === 'win32')('scans one source once for requests that arrive together', async () => {
    const { root, gitCommands } = createCatalogFixture();
    const request = (id, refresh) => handleConfigBridgeMessage({
      id,
      type: 'api:config/skills:catalog/source',
      payload: { sourceId: 'acme', refresh },
    }, createCtx(root), catalogDeps);

    const responses = await Promise.all([request('s1', false), request('s2', true), request('s3', true)]);

    for (const response of responses) {
      expect(response?.data.ok).toBe(true);
      expect(response?.data.items.map((item) => item.skillDir)).toEqual(['skills/alpha', 'skills/beta']);
    }
    const commands = gitCommands();
    expect(commands.filter((line) => line.startsWith('clone '))).toHaveLength(1);
    expect(commands.filter((line) => line.includes(' show '))).toEqual([]);
  });

  test.if(path.sep === '\\')('leaves out a listed folder whose name holds a backslash, which Windows would read as a way out of the clone', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-skills-escape-'));
    tempRoots.push(root);
    fs.mkdirSync(path.join(root, 'outside'));
    fs.writeFileSync(path.join(root, 'outside', 'SKILL.md'), '---\nname: outside\ndescription: Outside\n---\n');
    const work = path.join(root, 'work');
    fs.mkdirSync(work);
    const run = (args, input) => execFileSync('git', args, { cwd: work, input, encoding: 'utf8' }).trim();
    run(['init', '-q']);
    const blob = run(['hash-object', '-w', '--stdin'], '---\nname: outside\ndescription: Inside\n---\n');
    const folder = run(['mktree'], `100644 blob ${blob}\tSKILL.md\n`);
    const top = run(['mktree'], `040000 tree ${folder}\t..\\${path.basename(root)}\\outside\n`);
    run(['update-ref', 'refs/heads/main', run(['-c', 'user.name=lab', '-c', 'user.email=lab@example.com', 'commit-tree', top, '-m', 'escape'])]);
    run(['symbolic-ref', 'HEAD', 'refs/heads/main']);
    run(['clone', '-q', '--bare', work, path.join(root, 'remote', 'acme', 'skills.git')]);
    setEnv('GIT_CONFIG_COUNT', '1');
    setEnv('GIT_CONFIG_KEY_0', `url.${pathToFileURL(path.join(root, 'remote')).href}/.insteadOf`);
    setEnv('GIT_CONFIG_VALUE_0', 'https://github.com/');

    const response = await handleConfigBridgeMessage({ id: 'scan', type: 'api:config/skills:scan', payload: { source: 'acme/skills' } }, createCtx(os.tmpdir()), deps);

    expect(response?.data.items).toEqual([]);
  });

  describe.if(path.sep === '/')('a folder whose name Git could read as a pattern', () => {
    const namedFolders = {
      ...skillFile('skills1/one'),
      ...skillFile('skills[1]/two'),
      ...skillFile(':/three'),
      ...skillFile('\u00fcnicode/four'),
    };
    const scan = async (subpath, source = 'acme/skills') => (await handleConfigBridgeMessage({
      id: 'scan',
      type: 'api:config/skills:scan',
      payload: { source, subpath },
    }, createCtx(os.tmpdir()), deps))?.data;

    test.each([
      [':', ':/three'],
      ['\u00fcnicode', '\u00fcnicode/four'],
      ['skills1/', 'skills1/one'],
      ['./skills1', 'skills1/one'],
    ])('scans only the skills of the folder %s from its checkout', async (subpath, skillDir) => {
      const { gitCommands } = createCatalogFixture(namedFolders);
      expect((await scan(subpath)).items.map((item) => item.skillDir)).toEqual([skillDir]);
      expect(gitCommands().filter((line) => line.includes(' show '))).toEqual([]);
    });

    test('uses the explicit subpath for preview, saved scan and cache, even with a shorthand suffix', async () => {
      const { root } = createCatalogFixture({ ...skillFile(' team /review'), ...skillFile('team/other') });
      const source = 'acme/skills/team';
      expect((await scan(' team ', source)).items.map((item) => item.skillDir)).toEqual([' team /review']);
      const savedDeps = { ...deps, readSettings: async () => ({ skillCatalogs: [
        { id: 'ordinary', label: 'Ordinary', source },
        { id: 'spaced', label: 'Spaced', source, subpath: ' team ' },
        { id: 'spacedAlias', label: 'Spaced alias', source: 'acme/skills', subpath: ' team ' },
      ] }) };
      const listed = async (sourceId) => (await handleConfigBridgeMessage({ id: sourceId, type: 'api:config/skills:catalog/source', payload: { sourceId } }, createCtx(root), savedDeps))?.data.items.map((item) => item.skillDir);
      expect(await listed('ordinary')).toEqual(['team/other']);
      expect(await listed('spaced')).toEqual([' team /review']);
      expect(await listed('spacedAlias')).toEqual([' team /review']);
    });

    // Git's sparse-checkout patterns are lines, so a line break in a name cannot be one.
    test('scans a subpath with a line break from the tree, and reads a SKILL.md under such a folder with git show', async () => {
      const { gitCommands } = createCatalogFixture({ ...skillFile('a\nb/review', 'Broken'), ...skillFile('a/review', 'Plain') });
      expect((await scan('a\nb')).items.map((item) => [item.skillDir, item.description])).toEqual([['a\nb/review', 'Broken']]);
      expect(gitCommands().filter((line) => line.includes('sparse-checkout'))).toEqual([]);
      const before = gitCommands().length;
      expect((await scan('')).items.map((item) => [item.skillDir, item.installable])).toEqual([['a\nb/review', false], ['a/review', true]]);
      expect(gitCommands().slice(before).filter((line) => line.includes(' show HEAD:a'))).toHaveLength(1);
    });

    test('offers to install the skills the installer accepts, POSIX names included, and never shows what a SKILL.md link points to', async () => {
      const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-skills-outside-'));
      tempRoots.push(outside);
      fs.writeFileSync(path.join(outside, 'SKILL.md'), '---\nname: linked\ndescription: Outside secret\n---\n');
      createCatalogFixture({ ...namedFolders, ...skillFile('dir\\name/five'), ...skillFile('withlink') }, { 'linked/SKILL.md': path.join(outside, 'SKILL.md'), 'withlink/notes.md': '/etc/hosts' });
      const items = (await scan('')).items;
      expect(items.find((item) => item.skillDir === 'withlink')?.warnings).toContain('Symlinks are not supported in skills');
      expect(items.map((item) => [item.skillDir, item.installable, item.description])).toEqual([
        ['dir\\name/five', true, 'five'],
        ['\u00fcnicode/four', true, 'four'],
        ['linked', false, undefined],
        ['skills1/one', true, 'one'],
        [':/three', true, 'three'],
        ['skills[1]/two', true, 'two'],
        ['withlink', false, 'withlink'],
      ]);
    });

    // A content starting with `link:` is a symbolic link and one starting with `commit:` a submodule.
    const upper = '---\nname: review\ndescription: Upper\n---\n';
    const writeHead = (root, files) => {
      const bare = path.join(root, 'remote', 'acme', 'skills.git');
      const run = (args, input) => execFileSync('git', args, { cwd: bare, input, encoding: 'utf8', env: { ...process.env, GIT_INDEX_FILE: path.join(root, 'head-index') } }).trim();
      const entries = Object.entries(files).map(([file, content]) => {
        if (content.startsWith('commit:')) return `160000 ${content.slice('commit:'.length)}\t${file}`;
        return `${content.startsWith('link:') ? '120000' : '100644'} ${run(['hash-object', '-w', '--stdin'], content.replace(/^link:/, ''))}\t${file}`;
      });
      run(['update-index', '--add', '--index-info'], `${entries.join('\n')}\n`);
      run(['update-ref', 'HEAD', run(['-c', 'user.name=lab', '-c', 'user.email=lab@example.com', 'commit-tree', run(['write-tree']), '-m', 'head'])]);
    };

    // A file name longer than a file system allows can be committed from the index, but no checkout can write it.
    test('skips two selections that would install under one name, also in the conflict prompt and when a skipped folder cannot be checked out, installs a repeated one once, and keeps the installed skill', async () => {
      const { root } = createCatalogFixture(namedFolders);
      writeHead(root, { ...skillFile('team/review', 'Team'), ...skillFile('other/review', 'Other'), [`other/review/${'y'.repeat(300)}.md`]: 'long\n', ...skillFile('team/unique') });
      const skills = path.join(process.env.XDG_CONFIG_HOME, 'opencode', 'skills');
      fs.mkdirSync(path.join(skills, 'review'), { recursive: true });
      fs.writeFileSync(path.join(skills, 'review', 'SKILL.md'), 'Kept\n');
      tempRoots.push(path.join(skills, 'review'), path.join(skills, 'unique'));
      const install = async (conflictPolicy) => (await handleConfigBridgeMessage({
        id: 'install',
        type: 'api:config/skills:install',
        payload: { source: 'acme/skills', scope: 'user', conflictPolicy, selections: ['team/review', 'other/review', 'team/unique', 'team/unique'].map((skillDir) => ({ skillDir })) },
      }, createCtx(os.tmpdir()), deps))?.data;
      expect(await install('overwriteAll')).toMatchObject({
        ok: true,
        installed: [{ skillName: 'unique', skillDir: 'team/unique' }],
        skipped: [
          { skillName: 'review', reason: 'Multiple selected folders have this skill name' },
          { skillName: 'review', reason: 'Multiple selected folders have this skill name' },
        ],
      });
      expect(fs.readFileSync(path.join(skills, 'review', 'SKILL.md'), 'utf8')).toBe('Kept\n');
      expect((await install(undefined)).error.conflicts.map((conflict) => conflict.skillName)).toEqual(['unique']);
    });

    test('isolates a nested checkout failure without rejecting an unselected non-ASCII twin', async () => {
      const { root } = createCatalogFixture(namedFolders);
      writeHead(root, {
        ...skillFile('bundle'),
        ...skillFile('bundle/review'),
        ...skillFile('other/review'),
        ...skillFile('Équipe/isolated'),
        ...skillFile('équipe/isolated', 'Lower'),
        ...skillFile('Team/collision'),
        'team/collision/helper.md': 'Twin\n',
        [`bundle/review/${'y'.repeat(300)}.md`]: 'long\n',
      });
      setEnv('GIT_CONFIG_COUNT', '2');
      setEnv('GIT_CONFIG_KEY_1', 'core.ignoreCase');
      setEnv('GIT_CONFIG_VALUE_1', 'true');
      const skills = path.join(process.env.XDG_CONFIG_HOME, 'opencode', 'skills');
      for (const name of ['bundle', 'review', 'collision']) {
        const installed = path.join(skills, name);
        fs.mkdirSync(installed, { recursive: true });
        fs.writeFileSync(path.join(installed, 'SKILL.md'), `Kept ${name}\n`);
        tempRoots.push(installed);
      }
      tempRoots.push(path.join(skills, 'isolated'));
      const response = await handleConfigBridgeMessage({
        id: 'install',
        type: 'api:config/skills:install',
        payload: {
          source: 'acme/skills', scope: 'user', conflictPolicy: 'overwriteAll',
          selections: ['bundle', 'bundle/review', 'other/review', 'Équipe/isolated', 'Team/collision'].map((skillDir) => ({ skillDir })),
        },
      }, createCtx(os.tmpdir()), deps);
      expect(response?.data).toMatchObject({
        ok: true, installed: [{ skillName: 'isolated' }],
        skipped: [
          { skillName: 'bundle', reason: 'Failed to check out selected skill' },
          { skillName: 'review', reason: 'Multiple selected folders have this skill name' },
          { skillName: 'review', reason: 'Multiple selected folders have this skill name' },
          { skillName: 'collision', reason: 'Selected skill path is not a plain directory' },
        ],
      });
      expect(fs.readFileSync(path.join(skills, 'bundle', 'SKILL.md'), 'utf8')).toBe('Kept bundle\n');
      expect(fs.readFileSync(path.join(skills, 'review', 'SKILL.md'), 'utf8')).toBe('Kept review\n');
      expect(fs.readFileSync(path.join(skills, 'collision', 'SKILL.md'), 'utf8')).toBe('Kept collision\n');
      expect(fs.readFileSync(path.join(skills, 'isolated', 'SKILL.md'), 'utf8')).toContain('name: isolated');
    });

    // Where Git turns the paths it is given into NFC, the install cannot name a decomposed folder.
    test('marks a decomposed folder not installable under core.precomposeUnicode', async () => {
      const { root } = createCatalogFixture(namedFolders);
      writeHead(root, { 'Cafe\u0301/review/SKILL.md': upper });
      setEnv('GIT_CONFIG_COUNT', '2');
      setEnv('GIT_CONFIG_KEY_1', 'core.precomposeUnicode');
      setEnv('GIT_CONFIG_VALUE_1', 'true');
      expect((await scan('')).items.map((item) => [item.skillDir, item.installable])).toEqual([['Cafe\u0301/review', false]]);
    });

    test('marks a skill not installable when its SKILL.md is a submodule, not a file', async () => {
      const { root } = createCatalogFixture(namedFolders);
      writeHead(root, { 'module/SKILL.md': 'commit:1111111111111111111111111111111111111111', 'plain/SKILL.md': '---\nname: plain\ndescription: Plain\n---\n' });
      expect(Object.fromEntries((await scan('')).items.map((item) => [item.skillDir, item.installable]))).toEqual({ module: false, plain: true });
    });

    // Git sets core.ignoreCase and core.precomposeUnicode when the clone's volume folds letter case or Unicode
    // normalization; macOS and Windows then write twin spellings into one folder, so scan and install refuse them.
    // Where the volume keeps them apart, both offer and install them.
    test.each([
      ['an ASCII twin holds a file', 'true', 'false', { 'Team/review/SKILL.md': upper, 'team/review/helper.sh': 'echo\n' }, { 'Team/review': 'Selected skill path is not a plain directory' }],
      ['an ASCII twin holds a link', 'true', 'false', { 'Team/review/SKILL.md': upper, 'team/review/notes.md': 'link:/etc/hosts' }, { 'Team/review': 'Symlinks are not supported in skills' }],
      ['two folders differ in a non-ASCII letter', 'true', 'false', { '\u00c9quipe/review/SKILL.md': upper, '\u00e9quipe/review/SKILL.md': upper }, { '\u00c9quipe/review': 'Selected skill path is not a plain directory', '\u00e9quipe/review': 'Selected skill path is not a plain directory' }],
      ['two folders differ in Unicode normalization', 'true', 'true', { '\u00c9quipe/review/SKILL.md': upper, 'E\u0301quipe/review/SKILL.md': upper }, { '\u00c9quipe/review': 'Selected skill path is not a plain directory', 'E\u0301quipe/review': 'Selected skill path is not a plain directory' }],
      ['a skill holds two spellings of one folder', 'true', 'false', { 'review/SKILL.md': upper, 'review/Docs/guide.md': 'a\n', 'review/docs/reference.md': 'b\n' }, { review: 'Selected skill path is not a plain directory' }],
      ['a skill holds folders that differ in \u00df and \u1e9e', 'true', 'false', { 'review/SKILL.md': upper, 'review/\u00df/a.md': 'a\n', 'review/\u1e9e/b.md': 'b\n' }, { review: 'Selected skill path is not a plain directory' }],
      ['a case-sensitive volume keeps Docs and docs apart', 'false', 'false', { 'review/SKILL.md': upper, 'review/Docs/guide.md': 'a\n', 'review/docs/reference.md': 'b\n' }, { review: null }],
      ['a volume that keeps names as written holds a lone decomposed folder', 'false', 'false', { 'Cafe\u0301/review/SKILL.md': upper }, { 'Cafe\u0301/review': null }],
    ])('scans and installs alike when %s', async (_case, ignoreCase, precompose, files, expected) => {
      const { root } = createCatalogFixture(namedFolders);
      writeHead(root, files);
      setEnv('GIT_CONFIG_COUNT', '3');
      setEnv('GIT_CONFIG_KEY_1', 'core.ignoreCase');
      setEnv('GIT_CONFIG_VALUE_1', ignoreCase);
      setEnv('GIT_CONFIG_KEY_2', 'core.precomposeUnicode');
      setEnv('GIT_CONFIG_VALUE_2', precompose);
      tempRoots.push(path.join(process.env.XDG_CONFIG_HOME, 'opencode', 'skills', 'review'));
      expect(Object.fromEntries((await scan('')).items.map((item) => [item.skillDir, item.installable]))).toEqual(Object.fromEntries(Object.entries(expected).map(([dir, reason]) => [dir, reason === null])));
      const response = await handleConfigBridgeMessage({
        id: 'install',
        type: 'api:config/skills:install',
        payload: { source: 'acme/skills', scope: 'user', selections: Object.keys(expected).map((skillDir) => ({ skillDir })) },
      }, createCtx(os.tmpdir()), deps);
      expect(response?.data).toMatchObject({
        ok: true,
        installed: Object.keys(expected).filter((dir) => expected[dir] === null).map((skillDir) => ({ skillName: 'review', skillDir })),
        skipped: Object.keys(expected).filter((dir) => expected[dir] !== null).map((dir) => ({ skillName: 'review', reason: expected[dir] })),
      });
    });

    test.each([
      [':/three', 'three'],
      ['dir\\name/five', 'five'],
    ])('installs the exact POSIX folder %s', async (skillDir, skillName) => {
      createCatalogFixture({ ...namedFolders, ...skillFile('dir\\name/five') });
      const installed = path.join(process.env.XDG_CONFIG_HOME, 'opencode', 'skills', skillName);
      tempRoots.push(installed);
      const response = await handleConfigBridgeMessage({
        id: 'install',
        type: 'api:config/skills:install',
        payload: { source: 'acme/skills', scope: 'user', selections: [{ skillDir }] },
      }, createCtx(os.tmpdir()), deps);
      expect(response?.data).toMatchObject({ ok: true, installed: [{ skillName, skillDir }], skipped: [] });
      expect(fs.readFileSync(path.join(installed, 'SKILL.md'), 'utf8')).toContain(skillName);
    });

    test('refuses a selection that leads out of the clone before it clones anything', async () => {
      const { gitCommands } = createCatalogFixture(namedFolders);
      const response = await handleConfigBridgeMessage({
        id: 'install',
        type: 'api:config/skills:install',
        payload: { source: 'acme/skills', scope: 'user', selections: [{ skillDir: '../outside' }] },
      }, createCtx(os.tmpdir()), deps);
      expect(response?.data).toEqual({ ok: false, error: { kind: 'invalidSource', message: 'Invalid skill repository path' } });
      expect(gitCommands().filter((line) => line.startsWith('clone '))).toEqual([]);
    });

    test('reads nothing from outside the clone when the scan lists the tree because the checkout failed', async () => {
      const { root } = createCatalogFixture(namedFolders);
      fs.mkdirSync(path.join(root, 'local'));
      fs.writeFileSync(path.join(root, 'local', 'SKILL.md'), '---\nname: local\ndescription: Local file\n---\n');
      const bare = path.join(root, 'remote', 'acme', 'skills.git');
      const run = (args, input) => execFileSync('git', args, { cwd: bare, input, encoding: 'utf8' }).trim();
      const blob = (content) => run(['hash-object', '-w', '--stdin'], content);
      const local = run(['mktree'], `100644 blob ${blob('---\nname: local\ndescription: From the tree\n---\n')}\tSKILL.md\n`);
      const up = run(['mktree'], `040000 tree ${run(['mktree'], `040000 tree ${local}\tlocal\n`)}\t${path.basename(root)}\n`);
      const linked = run(['mktree'], `120000 blob ${blob('---\nname: linked\ndescription: Link text\n---\n')}\tSKILL.md\n`);
      const top = run(['mktree'], `040000 tree ${up}\t..\n040000 tree ${linked}\tlinked\n`);
      run(['update-ref', 'HEAD', run(['-c', 'user.name=lab', '-c', 'user.email=lab@example.com', 'commit-tree', top, '-m', 'fallback'])]);
      expect((await scan('')).items.map((item) => [item.skillDir, item.installable, item.description])).toEqual([
        ['linked', false, undefined],
        [`../${path.basename(root)}/local`, false, undefined],
      ]);
    });

    test('lists the skills of a repository whose list of files is larger than the Git output limit', async () => {
      const { root } = createCatalogFixture(namedFolders);
      const bare = path.join(root, 'remote', 'acme', 'skills.git');
      const run = (args, input) => execFileSync('git', args, { cwd: bare, input, encoding: 'utf8', maxBuffer: 64 << 20, env: { ...process.env, GIT_INDEX_FILE: path.join(root, 'large-index') } }).trim();
      const page = run(['hash-object', '-w', '--stdin'], 'page\n');
      const skill = run(['hash-object', '-w', '--stdin'], '---\nname: alpha\ndescription: Alpha\n---\n');
      // About 5 MB of names, more than the 4 MiB Git output limit the scan had. Long names keep the files few.
      const pages = Array.from({ length: 20_000 }, (_, i) => `100644 ${page}\tdocumentation/section-${i % 100}/${'long-page-name-'.repeat(15)}${i}.md`);
      run(['update-index', '--add', '--index-info'], [`100644 ${skill}\tskills/alpha/SKILL.md`, ...pages].join('\n'));
      run(['update-ref', 'HEAD', run(['-c', 'user.name=lab', '-c', 'user.email=lab@example.com', 'commit-tree', run(['write-tree']), '-m', 'large'])]);
      expect((await scan('')).items.map((item) => [item.skillDir, item.description])).toEqual([['skills/alpha', 'Alpha']]);
    });

    // A link and a regular file whose names differ only in letter case share one path on such a file system.
    test.if(fs.existsSync(os.tmpdir().toUpperCase()))('reads SKILL.md from Git, not through a link with the same name in another letter case', async () => {
      const { root } = createCatalogFixture(namedFolders);
      fs.writeFileSync(path.join(root, 'case-secret.md'), '---\nname: review\ndescription: Outside secret\n---\n');
      const bare = path.join(root, 'remote', 'acme', 'skills.git');
      const run = (args, input) => execFileSync('git', args, { cwd: bare, input, encoding: 'utf8' }).trim();
      const blob = (content) => run(['hash-object', '-w', '--stdin'], content);
      const review = run(['mktree'], `100644 blob ${blob('---\nname: review\ndescription: From the tree\n---\n')}\tSKILL.md\n120000 blob ${blob(path.join(root, 'case-secret.md'))}\tskill.md\n`);
      run(['update-ref', 'HEAD', run(['-c', 'user.name=lab', '-c', 'user.email=lab@example.com', 'commit-tree', run(['mktree'], `040000 tree ${review}\treview\n`), '-m', 'case'])]);
      expect((await scan('')).items.map((item) => [item.skillDir, item.description])).toEqual([['review', 'From the tree']]);
    });

    test.if(fs.existsSync(os.tmpdir().toUpperCase()))('refuses a folder named in another letter case, which Git does not list', async () => {
      createCatalogFixture(skillFile('team/review'));
      const response = await handleConfigBridgeMessage({
        id: 'install',
        type: 'api:config/skills:install',
        payload: { source: 'acme/skills', scope: 'user', selections: [{ skillDir: 'Team/review' }] },
      }, createCtx(os.tmpdir()), deps);
      expect(response?.data).toMatchObject({ ok: true, installed: [], skipped: [{ skillName: 'review', reason: 'SKILL.md not found in selected directory' }] });
      expect(fs.existsSync(path.join(process.env.XDG_CONFIG_HOME, 'opencode', 'skills', 'review'))).toBe(false);
    });

    // The checkout fails on `a/.git`, so the scan reads the tree, only that of the subpath when there is one. Where Git
    // folds letter case, the scan also reads the tree of a twin of the subpath folder.
    test.each([['Team', 'true', false], ['Team', 'false', true], ['', 'true', false]])('marks a skill by its folder\'s twin, with subpath "%s" and core.ignoreCase=%s, also when the checkout failed', async (subpath, ignoreCase, installable) => {
      const { root, gitCommands } = createCatalogFixture(namedFolders);
      const bare = path.join(root, 'remote', 'acme', 'skills.git');
      const run = (args, input) => execFileSync('git', args, { cwd: bare, input, encoding: 'utf8' }).trim();
      const tree = (lines) => run(['mktree'], lines.map((line) => `${line}\n`).join(''));
      const folder = (name, file, content) => tree([`040000 tree ${tree([`100644 blob ${run(['hash-object', '-w', '--stdin'], content)}\t${file}`])}\t${name}`]);
      const top = tree([
        `040000 tree ${folder('.git', 'SKILL.md', upper)}\ta`,
        `040000 tree ${folder('review', 'SKILL.md', upper)}\tTeam`,
        `040000 tree ${folder('review', 'helper.sh', 'echo\n')}\tteam`,
      ]);
      run(['update-ref', 'HEAD', run(['-c', 'user.name=lab', '-c', 'user.email=lab@example.com', 'commit-tree', top, '-m', 'fallback'])]);
      setEnv('GIT_CONFIG_COUNT', '2');
      setEnv('GIT_CONFIG_KEY_1', 'core.ignoreCase');
      setEnv('GIT_CONFIG_VALUE_1', ignoreCase);
      expect((await scan(subpath)).items.filter((item) => item.skillDir !== 'a/.git').map((item) => [item.skillDir, item.installable])).toEqual([['Team/review', installable]]);
      expect(gitCommands().filter((line) => line.includes('ls-tree -r -z HEAD'))).not.toEqual([]);
    });

    test('refuses a folder whose own SKILL.md is missing, even when a deeper file name ends in that path', async () => {
      createCatalogFixture(skillFile('team/review/x\tteam/review'));
      const response = await handleConfigBridgeMessage({
        id: 'install',
        type: 'api:config/skills:install',
        payload: { source: 'acme/skills', scope: 'user', selections: [{ skillDir: 'team/review' }] },
      }, createCtx(os.tmpdir()), deps);
      expect(response?.data).toMatchObject({ ok: true, installed: [], skipped: [{ skillName: 'review', reason: 'SKILL.md not found in selected directory' }] });
    });

    test('installs a skill under a folder whose name starts with two dots', async () => {
      createCatalogFixture(skillFile('..team/review', 'Dotted'));
      const response = await handleConfigBridgeMessage({
        id: 'install',
        type: 'api:config/skills:install',
        payload: { source: 'acme/skills', scope: 'user', selections: [{ skillDir: '..team/review' }] },
      }, createCtx(os.tmpdir()), deps);
      expect(response?.data).toMatchObject({ ok: true, installed: [{ skillName: 'review', skillDir: '..team/review' }], skipped: [] });
      const installed = path.join(process.env.XDG_CONFIG_HOME, 'opencode', 'skills', 'review');
      tempRoots.push(installed);
      expect(fs.readFileSync(path.join(installed, 'SKILL.md'), 'utf8')).toContain('Dotted');
    });

    // With core.symlinks=false, as on Windows by default, Git checks a link out as a plain file.
    test.each(['true', 'false'])('replaces the installed skill only with a complete copy without links, with core.symlinks=%s', async (symlinks) => {
      createCatalogFixture({ ...skillFile('team/evil', 'Linked'), ...skillFile('clean/evil', 'Clean') }, { 'team/evil/notes.md': '/etc/hostname' });
      setEnv('GIT_CONFIG_COUNT', '2');
      setEnv('GIT_CONFIG_KEY_1', 'core.symlinks');
      setEnv('GIT_CONFIG_VALUE_1', symlinks);
      const skills = path.join(process.env.XDG_CONFIG_HOME, 'opencode', 'skills');
      const installed = path.join(skills, 'evil');
      tempRoots.push(installed);
      fs.mkdirSync(installed, { recursive: true });
      fs.writeFileSync(path.join(installed, 'SKILL.md'), 'Kept\n');
      const overwrite = async (skillDir) => (await handleConfigBridgeMessage({
        id: 'install',
        type: 'api:config/skills:install',
        payload: { source: 'acme/skills', scope: 'user', selections: [{ skillDir }], conflictPolicy: 'overwriteAll' },
      }, createCtx(os.tmpdir()), deps))?.data;
      expect(await overwrite('team/evil')).toMatchObject({ ok: true, installed: [], skipped: [{ skillName: 'evil', reason: 'Symlinks are not supported in skills' }] });
      expect(fs.readFileSync(path.join(installed, 'SKILL.md'), 'utf8')).toBe('Kept\n');
      expect(await overwrite('clean/evil')).toMatchObject({ ok: true, installed: [{ skillName: 'evil', skillDir: 'clean/evil' }], skipped: [] });
      expect(fs.readFileSync(path.join(installed, 'SKILL.md'), 'utf8')).toContain('Clean');
      expect(fs.readdirSync(skills).filter((name) => name.startsWith('.skill-install-'))).toEqual([]);
    });

    // Overwrites the installed `evil` and installs `other`, while every rename onto `evil` whose source `failsFrom` accepts fails.
    const overwriteWithFailingRename = async (failsFrom) => {
      createCatalogFixture({ ...skillFile('clean/evil', 'Clean'), ...skillFile('clean/other', 'Other') });
      const skills = path.join(process.env.XDG_CONFIG_HOME, 'opencode', 'skills');
      const installed = path.join(skills, 'evil');
      tempRoots.push(installed, path.join(skills, 'other'));
      fs.mkdirSync(installed, { recursive: true });
      fs.writeFileSync(path.join(installed, 'SKILL.md'), 'Kept\n');
      const rename = fs.promises.rename;
      const renames = spyOn(fs.promises, 'rename').mockImplementation((from, to) => (
        to === installed && failsFrom(String(from)) ? Promise.reject(new Error('rename failed')) : rename(from, to)
      ));
      try {
        const response = await handleConfigBridgeMessage({
          id: 'install',
          type: 'api:config/skills:install',
          payload: { source: 'acme/skills', scope: 'user', selections: [{ skillDir: 'clean/evil' }, { skillDir: 'clean/other' }], conflictPolicy: 'overwriteAll' },
        }, createCtx(os.tmpdir()), deps);
        return { data: response?.data, installed, staging: fs.readdirSync(skills).filter((name) => name.startsWith('.skill-install-')) };
      } finally {
        renames.mockRestore();
      }
    };

    test('puts the installed skill back when the new copy cannot take its place', async () => {
      const { data, installed, staging } = await overwriteWithFailingRename((from) => from.endsWith(`${path.sep}next`));
      expect(data).toMatchObject({ ok: true, installed: [{ skillName: 'other' }], skipped: [{ skillName: 'evil', reason: 'rename failed' }] });
      expect(fs.readFileSync(path.join(installed, 'SKILL.md'), 'utf8')).toBe('Kept\n');
      expect(staging).toEqual([]);
    });

    test('keeps the installed skill and installs the other selections when the installed skill cannot be put back', async () => {
      const { data, staging } = await overwriteWithFailingRename(() => true);
      expect(data).toMatchObject({ ok: true, installed: [{ skillName: 'other' }], skipped: [{ skillName: 'evil' }] });
      expect(staging).toHaveLength(1);
      const kept = path.join(process.env.XDG_CONFIG_HOME, 'opencode', 'skills', staging[0], 'previous');
      tempRoots.push(path.dirname(kept));
      expect(data.skipped[0].reason).toBe(`rename failed. The installed skill could not be put back; it is kept in ${kept}`);
      expect(fs.readFileSync(path.join(kept, 'SKILL.md'), 'utf8')).toBe('Kept\n');
    });

    test('skips a selection through a linked folder and keeps the installed skill of that name', async () => {
      const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-skills-outside-'));
      tempRoots.push(outside);
      fs.mkdirSync(path.join(outside, 'evil'));
      fs.writeFileSync(path.join(outside, 'evil', 'SKILL.md'), '---\nname: evil\ndescription: Outside\n---\n');
      createCatalogFixture(namedFolders, { linked: outside });
      const installed = path.join(process.env.XDG_CONFIG_HOME, 'opencode', 'skills', 'evil');
      tempRoots.push(installed);
      fs.mkdirSync(installed, { recursive: true });
      fs.writeFileSync(path.join(installed, 'SKILL.md'), 'Kept\n');
      const response = await handleConfigBridgeMessage({
        id: 'install',
        type: 'api:config/skills:install',
        payload: { source: 'acme/skills', scope: 'user', selections: [{ skillDir: 'linked/evil' }], conflictPolicy: 'overwriteAll' },
      }, createCtx(os.tmpdir()), deps);
      expect(response?.data).toMatchObject({ ok: true, installed: [], skipped: [{ skillName: 'evil', reason: 'Selected skill path is not a plain directory' }] });
      expect(fs.readFileSync(path.join(installed, 'SKILL.md'), 'utf8')).toBe('Kept\n');
    });

    test('checks out the skills of a bracketed folder instead of reading each one with git show', async () => {
      const { gitCommands } = createCatalogFixture(namedFolders);
      expect((await scan('skills[1]')).items.map((item) => item.skillDir)).toEqual(['skills[1]/two']);
      expect(gitCommands().filter((line) => line.includes(' show '))).toEqual([]);
    });

    test('scans the skills of an ordinary folder when VS Code inherits Git literal pathspec mode', async () => {
      createCatalogFixture(namedFolders);
      setEnv('GIT_LITERAL_PATHSPECS', '1');
      expect((await scan('skills1')).items.map((item) => item.skillDir)).toEqual(['skills1/one']);
    });

    test('installs the skill of a folder whose name starts with a space, not the one without it', async () => {
      createCatalogFixture({ ...skillFile(' team/review', 'Spaced'), ...skillFile('team/review', 'Plain') });
      const response = await handleConfigBridgeMessage({
        id: 'install',
        type: 'api:config/skills:install',
        payload: { source: 'acme/skills', scope: 'user', selections: [{ skillDir: ' team/review' }] },
      }, createCtx(os.tmpdir()), deps);
      expect(response?.data).toMatchObject({ ok: true, installed: [{ skillName: 'review', skillDir: ' team/review' }] });
      const installed = path.join(process.env.XDG_CONFIG_HOME, 'opencode', 'skills', 'review');
      tempRoots.push(installed);
      expect(fs.readFileSync(path.join(installed, 'SKILL.md'), 'utf8')).toContain('Spaced');
    });

    test('installs every file of the skill in the folder, not the skill its pattern matches', async () => {
      createCatalogFixture({
        '.gitattributes': '*.txt text eol=crlf\n',
        ...skillFile('skills[1]/a', 'Bracket'),
        'skills[1]/a/docs/guide.txt': 'one\ntwo\n',
        ...skillFile('skills1/a', 'Plain'),
      });
      const response = await handleConfigBridgeMessage({
        id: 'install',
        type: 'api:config/skills:install',
        payload: { source: 'acme/skills', scope: 'user', selections: [{ skillDir: 'skills[1]/a' }] },
      }, createCtx(os.tmpdir()), deps);
      expect(response?.data).toMatchObject({ ok: true, installed: [{ skillName: 'a', skillDir: 'skills[1]/a' }], skipped: [] });
      const installed = path.join(process.env.XDG_CONFIG_HOME, 'opencode', 'skills', 'a');
      tempRoots.push(installed);
      expect(fs.readdirSync(installed, { recursive: true }).sort()).toEqual(['SKILL.md', 'docs', path.join('docs', 'guide.txt')]);
      expect(fs.readFileSync(path.join(installed, 'SKILL.md'), 'utf8')).toContain('Bracket');
      expect(fs.readFileSync(path.join(installed, 'docs', 'guide.txt'), 'utf8')).toBe('one\r\ntwo\r\n');
    });
  });

  test('answers an unknown source with an error', async () => {
    const response = await handleConfigBridgeMessage({
      id: 's4',
      type: 'api:config/skills:catalog/source',
      payload: { sourceId: 'missing' },
    }, createCtx(os.tmpdir()), deps);

    expect(response?.data).toEqual({ ok: false, error: { kind: 'invalidSource', message: 'Unknown source' } });
  });
});

describe('VS Code plugin switches', () => {
  test('switches an entry off in its own store and reports it in the list', async () => {
    const root = path.join(scratchConfigRoot, 'xdg', 'opencode');
    fs.mkdirSync(root, { recursive: true });
    tempRoots.push(root);
    process.env.OPENCODE_CONFIG = path.join(root, 'opencode.json');
    fs.writeFileSync(process.env.OPENCODE_CONFIG, JSON.stringify({ plugins: ['leakshield'] }));
    const storage = fs.mkdtempSync(path.join(scratchConfigRoot, 'storage-'));
    tempRoots.push(storage);
    const ctx = createCtx(root);
    ctx.context.globalStorageUri.fsPath = storage;

    const listed = await handleConfigBridgeMessage(
      { id: 'l', type: 'api:config/plugins', payload: { target: 'list', directory: root } },
      ctx,
      deps,
    );
    const entry = listed.data.entries.find((candidate) => candidate.spec === 'leakshield');
    expect(entry.switchState).toBe('on');

    const off = await handleConfigBridgeMessage({
      id: 'off',
      type: 'api:config/plugins',
      payload: { method: 'PUT', target: 'entry', action: 'enabled', pluginId: entry.id, body: { enabled: false }, directory: root },
    }, ctx, deps);
    expect(off.success).toBe(true);
    expect(off.data).toMatchObject({ enabled: false, resource: 'plugin:leakshield', changed: true, requiresManualRestart: false });
    expect(readJson(path.join(storage, 'plugin-switches.json'))).toEqual({ version: 1, disabled: ['plugin:leakshield'] });

    const after = await handleConfigBridgeMessage(
      { id: 'l2', type: 'api:config/plugins', payload: { target: 'list', directory: root } },
      ctx,
      deps,
    );
    expect(after.data.entries.find((candidate) => candidate.spec === 'leakshield').switchState).toBe('off');
  });

  test('keeps the saved switch and asks for a restart when the managed layer cannot be rewritten', async () => {
    const root = path.join(scratchConfigRoot, 'xdg', 'opencode');
    fs.mkdirSync(root, { recursive: true });
    tempRoots.push(root);
    process.env.OPENCODE_CONFIG = path.join(root, 'opencode.json');
    fs.writeFileSync(process.env.OPENCODE_CONFIG, JSON.stringify({ plugins: ['leakshield'] }));
    const storage = fs.mkdtempSync(path.join(scratchConfigRoot, 'storage-'));
    tempRoots.push(storage);
    const base = createCtx(root);
    base.context.globalStorageUri.fsPath = storage;
    const ctx = {
      ...base,
      manager: { ...base.manager, refreshPluginSwitches: async () => { throw new Error('disk full'); } },
    };

    const listed = await handleConfigBridgeMessage(
      { id: 'l', type: 'api:config/plugins', payload: { target: 'list', directory: root } },
      ctx,
      deps,
    );
    const entry = listed.data.entries.find((candidate) => candidate.spec === 'leakshield');
    const off = await handleConfigBridgeMessage({
      id: 'off',
      type: 'api:config/plugins',
      payload: { method: 'PUT', target: 'entry', action: 'enabled', pluginId: entry.id, body: { enabled: false }, directory: root },
    }, ctx, deps);

    expect(off.success).toBe(true);
    expect(off.data).toMatchObject({ enabled: false, changed: true, requiresReload: false, requiresManualRestart: true });
    expect(readJson(path.join(storage, 'plugin-switches.json'))).toEqual({ version: 1, disabled: ['plugin:leakshield'] });
  });

  test('reports a plugin a config allow keeps loading and refuses to switch it off', async () => {
    const root = path.join(scratchConfigRoot, 'xdg', 'opencode');
    fs.mkdirSync(root, { recursive: true });
    tempRoots.push(root);
    process.env.OPENCODE_CONFIG = path.join(root, 'opencode.json');
    fs.writeFileSync(process.env.OPENCODE_CONFIG, JSON.stringify({
      plugins: ['leakshield'],
      policies: [{ action: 'plugin.use', resource: '*', effect: 'allow' }],
    }));
    const storage = fs.mkdtempSync(path.join(scratchConfigRoot, 'storage-'));
    tempRoots.push(storage);
    const ctx = createCtx(root);
    ctx.context.globalStorageUri.fsPath = storage;

    const listed = await handleConfigBridgeMessage(
      { id: 'l', type: 'api:config/plugins', payload: { target: 'list', directory: root } },
      ctx,
      deps,
    );
    const entry = listed.data.entries.find((candidate) => candidate.spec === 'leakshield');
    expect(entry.switchState).toBe('overridden');

    let thrown;
    try {
      await handleConfigBridgeMessage({
        id: 'off',
        type: 'api:config/plugins',
        payload: { method: 'PUT', target: 'entry', action: 'enabled', pluginId: entry.id, body: { enabled: false }, directory: root },
      }, ctx, deps);
    } catch (error) {
      thrown = error;
    }
    expect(thrown?.code).toBe('SWITCH_OVERRIDDEN');
    expect(fs.existsSync(path.join(storage, 'plugin-switches.json'))).toBe(false);
  });

  test.each(['external', 'shared'])('refuses a switch in %s mode', async (mode) => {
    const base = createCtx(os.tmpdir());
    const ctx = {
      ...base,
      manager: {
        ...base.manager,
        getDebugInfo: () => ({ mode }),
      },
    };
    let thrown;
    try {
      await handleConfigBridgeMessage({
        id: 'x',
        type: 'api:config/plugins',
        payload: { method: 'PUT', target: 'entry', action: 'enabled', pluginId: 'id', body: { enabled: false } },
      }, ctx, deps);
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(Error);
    expect(thrown?.code).toBe('SWITCH_UNAVAILABLE');
  });
});

describe('magic prompt bridge', () => {
  test('hands the parsed request to the host and returns its status and body', async () => {
    const handleMagicPromptRequest = mock(async () => ({ status: 409, body: { error: 'bad file', code: 'project_config_invalid' } }));
    const send = (body) => handleConfigBridgeMessage({
      id: 'm1',
      type: 'api:magic-prompts',
      payload: { method: 'PUT', id: 'plan.todo.instructions', query: { projectId: ['path_abc'], scope: ['project'], sessionDirectory: [] }, body },
    }, undefined, { ...deps, handleMagicPromptRequest });

    const response = await send({ text: '' });
    // A selector in the body is reported, so the host refuses it instead of writing the global file.
    await send({ text: 'x', scope: 'project' });

    expect(handleMagicPromptRequest.mock.calls.map(([request]) => request)).toEqual([
      { method: 'PUT', id: 'plan.todo.instructions', projectId: ['path_abc'], scope: ['project'], sessionDirectory: [], text: '', bodyNamesSelector: false },
      { method: 'PUT', id: 'plan.todo.instructions', projectId: ['path_abc'], scope: ['project'], sessionDirectory: [], text: 'x', bodyNamesSelector: true },
    ]);
    expect(response).toEqual({ id: 'm1', type: 'api:magic-prompts', success: true, data: { status: 409, body: { error: 'bad file', code: 'project_config_invalid' } } });
  });
});
