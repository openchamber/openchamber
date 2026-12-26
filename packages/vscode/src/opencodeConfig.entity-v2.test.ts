import { after, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import yaml from 'yaml';

// Path constants freeze when the module loads, so point XDG_CONFIG_HOME at a
// scratch directory BEFORE importing. Nothing here may touch the real
// ~/.config/opencode.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-entity-v2-'));
process.env.XDG_CONFIG_HOME = path.join(root, 'xdg');
process.env.OPENCODE_CONFIG = '';

// Deferred so the env above is in place first; tsx compiles this file to CJS,
// where top-level await is unavailable.
let configModule: Promise<typeof import('./opencodeConfig')> | undefined;
const loadConfig = () => (configModule ??= import('./opencodeConfig'));

let projectDir: string;

const write = (relativePath: string, content: string) => {
  const filePath = path.join(projectDir, relativePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
  return filePath;
};

const readJson = (filePath: string) => JSON.parse(fs.readFileSync(filePath, 'utf8'));

const readMd = (filePath: string) => {
  const content = fs.readFileSync(filePath, 'utf8');
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/);
  if (!match) return { frontmatter: {}, body: content.trim() };
  return { frontmatter: yaml.parse(match[1]) || {}, body: match[2].trim() };
};

describe('VS Code entity modules speak OpenCode 2 shapes', () => {
  beforeEach(() => {
    projectDir = fs.mkdtempSync(path.join(root, 'project-'));
  });

  after(() => {
    fs.rmSync(root, { recursive: true, force: true });
    delete process.env.XDG_CONFIG_HOME;
    delete process.env.OPENCODE_CONFIG;
  });

  test('reads a v1 agent markdown file and answers the v2 shape', async () => {
    const { getAgentConfig } = await loadConfig();
    write('.opencode/agent/reviewer.md', [
      '---',
      'description: Reviewer',
      'model: anthropic/claude-sonnet-4-5',
      'variant: high',
      'temperature: 0.4',
      'maxSteps: 9',
      'permission:',
      '  bash:',
      '    "git push *": ask',
      '  edit: deny',
      '---',
      '',
      'Review for correctness.',
    ].join('\n'));

    const result = getAgentConfig('reviewer', projectDir);
    assert.equal(result.source, 'md');
    assert.equal(result.legacy, true);
    assert.deepEqual(result.config, {
      description: 'Reviewer',
      model: 'anthropic/claude-sonnet-4-5#high',
      steps: 9,
      system: 'Review for correctness.',
      request: { body: { temperature: 0.4 } },
      permissions: [
        { action: 'shell', resource: 'git push *', effect: 'ask' },
        { action: 'edit', resource: '*', effect: 'deny' },
      ],
    });
  });

  test('rewrites a v1 agent file in place, at its own path, in v2 shape', async () => {
    const { updateAgent } = await loadConfig();
    const agentPath = write('.opencode/agent/reviewer.md', [
      '---',
      'description: Reviewer',
      'temperature: 0.4',
      'permission:',
      '  bash: ask',
      '---',
      '',
      'Old prompt.',
    ].join('\n'));

    const result = updateAgent('reviewer', { description: 'Careful reviewer' }, projectDir);

    // Same file: OpenChamber never moves an entity between directories.
    assert.equal(result.path, agentPath);
    assert.equal(fs.existsSync(path.join(projectDir, '.opencode', 'agents', 'reviewer.md')), false);

    const parsed = readMd(agentPath);
    assert.deepEqual(parsed.frontmatter, {
      description: 'Careful reviewer',
      request: { body: { temperature: 0.4 } },
      permissions: [{ action: 'shell', resource: '*', effect: 'ask' }],
    });
    assert.equal(parsed.body, 'Old prompt.');
  });

  test('writes the permission rule array when the client sends a v1 map', async () => {
    const { updateAgent } = await loadConfig();
    write('.opencode/agents/reviewer.md', '---\ndescription: Reviewer\n---\n\nPrompt.\n');

    updateAgent('reviewer', { permission: { task: 'deny', write: 'allow' } }, projectDir);

    const parsed = readMd(path.join(projectDir, '.opencode', 'agents', 'reviewer.md'));
    assert.deepEqual(parsed.frontmatter.permissions, [
      { action: 'subagent', resource: '*', effect: 'deny' },
      { action: 'edit', resource: '*', effect: 'allow' },
    ]);
    assert.equal(parsed.frontmatter.permission, undefined);
  });

  test('creates a new agent in the v2 agents directory', async () => {
    const { createAgent } = await loadConfig();
    createAgent('fresh', { description: 'Fresh', system: 'Do the thing.' }, projectDir, 'project');

    const created = path.join(projectDir, '.opencode', 'agents', 'fresh.md');
    assert.equal(fs.existsSync(created), true);
    assert.deepEqual(readMd(created), { frontmatter: { description: 'Fresh' }, body: 'Do the thing.' });
  });

  test('moves a v1 JSON agent entry into the agents section of the same file', async () => {
    const { updateAgent } = await loadConfig();
    const configPath = write('opencode.json', JSON.stringify({
      agent: {
        reviewer: { prompt: 'Old', permission: { bash: 'ask' } },
        other: { prompt: 'Untouched' },
      },
    }, null, 2));

    updateAgent('reviewer', { system: 'New' }, projectDir);

    const written = readJson(configPath);
    assert.deepEqual(written.agent, { other: { prompt: 'Untouched' } });
    assert.deepEqual(written.agents.reviewer, {
      system: 'New',
      permissions: [{ action: 'shell', resource: '*', effect: 'ask' }],
    });
  });

  test('clears v1 fields at the v2 location they moved to', async () => {
    const { updateAgent } = await loadConfig();
    const configPath = write('opencode.json', JSON.stringify({
      agent: { build: { variant: 'fast', temperature: 0.3, top_p: 0.8, mode: 'subagent' } },
    }, null, 2));

    // The client still names the v1 fields, but on a v2 entity `variant` is the
    // `#` suffix on `model` and `temperature`/`top_p` live in `request.body`.
    updateAgent('build', { variant: null, temperature: null, top_p: null }, projectDir);

    const written = readJson(configPath);
    assert.equal(written.agent, undefined);
    assert.deepEqual(written.agents.build, { mode: 'subagent' });
  });

  test('drops only the variant when a model is set', async () => {
    const { updateAgent } = await loadConfig();
    write('.opencode/agents/reviewer.md', '---\nmodel: anthropic/claude-sonnet-4-5#high\n---\n\nPrompt.\n');

    updateAgent('reviewer', { variant: null }, projectDir);

    const parsed = readMd(path.join(projectDir, '.opencode', 'agents', 'reviewer.md'));
    assert.equal(parsed.frontmatter.model, 'anthropic/claude-sonnet-4-5');
  });

  test('reports global and agent rules in evaluation order', async () => {
    const { getAgentPermissions } = await loadConfig();
    write('opencode.json', JSON.stringify({ permission: { edit: 'allow' }, tools: { websearch: false } }, null, 2));
    write('.opencode/agents/reviewer.md', [
      '---',
      'permissions:',
      '  - action: edit',
      '    resource: "*"',
      '    effect: deny',
      '---',
      '',
      'Prompt.',
    ].join('\n'));

    const result = getAgentPermissions('reviewer', projectDir);
    assert.deepEqual(result.agent, [{ action: 'edit', resource: '*', effect: 'deny' }]);
    assert.deepEqual(result.effective, [
      { action: 'websearch', resource: '*', effect: 'deny', source: 'global' },
      { action: 'edit', resource: '*', effect: 'allow', source: 'global' },
      { action: 'edit', resource: '*', effect: 'deny', source: 'agent' },
    ]);
  });

  test('counts the rules of a global opencode.jsonc beside opencode.json', async () => {
    const { getAgentPermissions } = await loadConfig();
    const globalDir = path.join(root, 'xdg', 'opencode');
    fs.mkdirSync(globalDir, { recursive: true });
    try {
      fs.writeFileSync(path.join(globalDir, 'opencode.json'), '{}');
      fs.writeFileSync(path.join(globalDir, 'opencode.jsonc'), '{ "permission": { "edit": "deny" } }');
      assert.deepEqual(getAgentPermissions('reviewer', projectDir).effective, [
        { action: 'edit', resource: '*', effect: 'deny', source: 'global' },
      ]);
    } finally {
      fs.rmSync(globalDir, { recursive: true, force: true });
    }
  });

  test('reads a v1 command file and rewrites it in place as subagent', async () => {
    const { getCommandConfig, updateCommand } = await loadConfig();
    const commandPath = write('.opencode/command/review.md', [
      '---',
      'description: Review',
      'model: anthropic/claude-sonnet-4-5',
      'variant: high',
      'subtask: true',
      '---',
      '',
      'Review the current changes.',
    ].join('\n'));

    assert.deepEqual(getCommandConfig('review', projectDir).config, {
      description: 'Review',
      model: 'anthropic/claude-sonnet-4-5#high',
      subagent: true,
      template: 'Review the current changes.',
    });

    const result = updateCommand('review', { description: 'Review changes' }, projectDir);
    assert.equal(result.path, commandPath);
    assert.deepEqual(readMd(commandPath).frontmatter, {
      description: 'Review changes',
      model: 'anthropic/claude-sonnet-4-5#high',
      subagent: true,
    });
  });

  test('rewrites a v1 theme color as the hex OpenCode migrates it to', async () => {
    const { updateAgent } = await loadConfig();
    const agentPath = write('.opencode/agent/tinted.md', [
      '---',
      'description: Tinted',
      'color: primary',
      '---',
      '',
      'Prompt.',
    ].join('\n'));

    updateAgent('tinted', { description: 'Still tinted' }, projectDir);

    assert.deepEqual(readMd(agentPath).frontmatter, { description: 'Still tinted', color: '#aaaaaa' });
  });

  test('answers the project v1 override when the user file already holds the v2 spelling', async () => {
    const { getMcpConfig, listMcpConfigs, updateMcpConfig } = await loadConfig();
    const userConfigPath = path.join(process.env.XDG_CONFIG_HOME as string, 'opencode', 'opencode.json');
    fs.mkdirSync(path.dirname(userConfigPath), { recursive: true });
    fs.writeFileSync(userConfigPath, JSON.stringify({
      mcp: { servers: { docs: { type: 'remote', url: 'https://global.example.com/mcp' } } },
    }, null, 2), 'utf8');
    const projectConfigPath = write('.opencode/opencode.json', JSON.stringify({
      mcp: { docs: { type: 'remote', url: 'https://project.example.com/mcp', timeout: 5000 } },
    }, null, 2));

    try {
      const entry = getMcpConfig('docs', projectDir);
      assert.equal(entry?.type === 'remote' ? entry.url : null, 'https://project.example.com/mcp');
      assert.equal(entry?.scope, 'project');
      assert.equal(entry?.legacy, true);
      const listed = listMcpConfigs(projectDir).find((item) => item.name === 'docs');
      assert.equal(listed?.type === 'remote' ? listed.url : null, 'https://project.example.com/mcp');

      updateMcpConfig('docs', { timeout: { catalog: 9000, execution: 9000 } }, projectDir);

      assert.deepEqual(readJson(projectConfigPath).mcp, {
        servers: { docs: { type: 'remote', url: 'https://project.example.com/mcp', timeout: { catalog: 9000, execution: 9000 } } },
      });
      assert.equal(readJson(userConfigPath).mcp.servers.docs.url, 'https://global.example.com/mcp');
    } finally {
      fs.rmSync(userConfigPath, { force: true });
    }
  });

  test('lists MCP servers from parent folders and edits them where OpenCode reads them', async () => {
    const { createMcpConfig, getMcpConfig, listMcpConfigs, updateMcpConfig, deleteMcpConfig } = await loadConfig();
    const workspace = fs.mkdtempSync(path.join(root, 'workspace-'));
    const appDir = path.join(workspace, 'packages', 'app');
    fs.mkdirSync(appDir, { recursive: true });
    const parentFile = path.join(workspace, 'opencode.jsonc');
    fs.writeFileSync(parentFile, [
      '{',
      '  // shared by every package',
      '  "mcp": { "servers": { "docs": { "type": "remote", "url": "https://parent.example.com/mcp" } } }',
      '}',
    ].join('\n'), 'utf8');

    assert.deepEqual(
      listMcpConfigs(appDir).map(({ name, scope }) => [name, scope]),
      [['docs', 'user']],
    );
    assert.throws(() => createMcpConfig('docs', { type: 'local', command: ['x'] }, appDir, 'project'), /already exists/);
    assert.deepEqual(updateMcpConfig('docs', { disabled: true }, appDir), { path: parentFile });
    assert.equal(getMcpConfig('docs', appDir)?.disabled, true);
    assert.match(fs.readFileSync(parentFile, 'utf8'), /\/\/ shared by every package/);

    // Any .opencode/ folder on the way outranks plain opencode.json(c) files,
    // and the project's own .opencode/opencode.jsonc outranks that.
    fs.mkdirSync(path.join(workspace, '.opencode'));
    fs.writeFileSync(path.join(workspace, '.opencode', 'opencode.json'), JSON.stringify({
      mcp: { servers: { docs: { type: 'remote', url: 'https://parent-dot.example.com/mcp' } } },
    }), 'utf8');
    fs.writeFileSync(path.join(appDir, 'opencode.json'), JSON.stringify({
      mcp: { servers: { docs: { type: 'remote', url: 'https://app.example.com/mcp' } } },
    }), 'utf8');
    const docs = getMcpConfig('docs', appDir);
    assert.equal(docs?.type === 'remote' ? docs.url : null, 'https://parent-dot.example.com/mcp');
    const appDotJsonc = path.join(appDir, '.opencode', 'opencode.jsonc');
    fs.mkdirSync(path.dirname(appDotJsonc));
    fs.writeFileSync(appDotJsonc, JSON.stringify({
      mcp: { servers: { docs: { type: 'remote', url: 'https://app-dot.example.com/mcp' } } },
    }), 'utf8');
    assert.equal(getMcpConfig('docs', appDir)?.scope, 'project');

    assert.deepEqual(deleteMcpConfig('docs', appDir), { path: appDotJsonc });
    assert.equal(getMcpConfig('docs', appDir)?.scope, 'user');
    assert.match(fs.readFileSync(parentFile, 'utf8'), /"disabled": true/);
  });

  test('lists and edits global JSONC MCP servers beside a JSON config', async () => {
    const { createMcpConfig, getMcpConfig, listMcpConfigs, updateMcpConfig, deleteMcpConfig } = await loadConfig();
    const configDir = path.join(root, 'xdg', 'opencode');
    const jsonPath = path.join(configDir, 'opencode.json');
    const jsoncPath = path.join(configDir, 'opencode.jsonc');
    fs.mkdirSync(configDir, { recursive: true });
    const primary = JSON.stringify({
      mcp: { servers: { docs: { type: 'remote', url: 'https://primary.example.com/mcp' } } },
    }, null, 2);
    fs.writeFileSync(jsonPath, primary, 'utf8');
    fs.writeFileSync(jsoncPath, [
      '{',
      '  // These global servers override and extend opencode.json.',
      '  "mcp": {',
      '    "docs": { "type": "remote", "url": "https://override.example.com/mcp" },',
      '    "codesearch": { "type": "local", "command": ["codesearch", "mcp"], "enabled": true }',
      '  }',
      '}',
    ].join('\n'), 'utf8');

    try {
      assert.deepEqual(listMcpConfigs(projectDir).map(({ name }) => name).sort(), ['codesearch', 'docs']);
      const docs = getMcpConfig('docs', projectDir);
      assert.equal(docs?.type === 'remote' ? docs.url : null, 'https://override.example.com/mcp');
      assert.equal(docs?.scope, 'user');
      assert.equal(docs?.legacy, true);
      assert.equal(getMcpConfig('codesearch', projectDir)?.disabled, false);
      assert.throws(() => createMcpConfig('codesearch', { type: 'local', command: ['other'] }, projectDir), /already exists/);

      assert.deepEqual(updateMcpConfig('codesearch', { disabled: true }, projectDir), { path: jsoncPath });
      assert.deepEqual(updateMcpConfig('docs', { disabled: true }, projectDir), { path: jsoncPath });
      assert.equal(fs.readFileSync(jsonPath, 'utf8'), primary);
      assert.equal(getMcpConfig('codesearch', projectDir)?.disabled, true);
      assert.equal(getMcpConfig('docs', projectDir)?.disabled, true);
      assert.match(fs.readFileSync(jsoncPath, 'utf8'), /\/\/ These global servers override/);

      assert.deepEqual(deleteMcpConfig('codesearch', projectDir), { path: jsoncPath });
      assert.equal(getMcpConfig('codesearch', projectDir), null);
      assert.equal(getMcpConfig('docs', projectDir)?.type, 'remote');
      assert.equal(fs.readFileSync(jsonPath, 'utf8'), primary);

      const malformed = '{ "mcp": { "docs":';
      fs.writeFileSync(jsoncPath, malformed, 'utf8');
      assert.throws(() => updateMcpConfig('docs', { disabled: false }, projectDir), /contains invalid JSONC/);
      assert.equal(fs.readFileSync(jsonPath, 'utf8'), primary);
      assert.equal(fs.readFileSync(jsoncPath, 'utf8'), malformed);

      fs.writeFileSync(jsonPath, '{}', 'utf8');
      assert.throws(() => listMcpConfigs(projectDir), /contains invalid JSONC/);
      assert.throws(() => getMcpConfig('docs', projectDir), /contains invalid JSONC/);
    } finally {
      fs.rmSync(jsonPath, { force: true });
      fs.rmSync(jsoncPath, { force: true });
    }
  });

  test('reads a v1 mcp entry and rewrites it under mcp.servers in the same file', async () => {
    const { getMcpConfig, updateMcpConfig } = await loadConfig();
    const configPath = write('opencode.json', JSON.stringify({
      mcp: { playwright: { type: 'local', command: ['npx', '@playwright/mcp'], enabled: true, timeout: 30000 } },
    }, null, 2));

    const entry = getMcpConfig('playwright', projectDir);
    assert.equal(entry?.type, 'local');
    assert.equal(entry?.disabled, false);
    assert.deepEqual(entry?.timeout, { catalog: 30000, execution: 30000 });
    assert.equal(entry?.legacy, true);

    updateMcpConfig('playwright', { disabled: true }, projectDir);

    const written = readJson(configPath);
    assert.equal(written.mcp.playwright, undefined);
    assert.deepEqual(written.mcp.servers.playwright, {
      type: 'local',
      command: ['npx', '@playwright/mcp'],
      disabled: true,
      timeout: { catalog: 30000, execution: 30000 },
    });
  });

  test('removes exactly the built-in override it read, from Markdown and from JSON', async () => {
    const { getAgentConfig, updateAgent } = await loadConfig();
    const written = updateAgent('build', { mode: 'subagent', overrideRevision: getAgentConfig('build', projectDir).revision }, projectDir);
    const overridePath = path.join(process.env.XDG_CONFIG_HOME ?? '', 'opencode', 'agents', 'build.md');
    assert.equal(fs.existsSync(overridePath), true);
    const read = getAgentConfig('build', projectDir);
    assert.equal(read.builtInMode, 'primary');
    assert.equal('revision' in written && written.revision, read.revision);
    updateAgent('build', { mode: null, removeIfEmpty: true, overrideRevision: read.revision }, projectDir);
    assert.equal(fs.existsSync(overridePath), false);

    const configPath = write('opencode.json', JSON.stringify({
      agents: { plan: { description: 'Plan carefully' }, build: { mode: 'primary' } },
    }));
    const { revision } = getAgentConfig('plan', projectDir);
    updateAgent('plan', { description: null, removeIfEmpty: true, overrideRevision: revision }, projectDir);
    assert.deepEqual(readJson(configPath).agents, { build: { mode: 'primary' } });
  });

  test('keeps an override that was replaced, or outranked, after the form read it', async () => {
    const { getAgentConfig, updateAgent } = await loadConfig();
    const configPath = write('opencode.json', JSON.stringify({ agents: { plan: { mode: 'all' } } }));
    const { revision } = getAgentConfig('plan', projectDir);
    const revert = { mode: null, description: null, removeIfEmpty: true, overrideRevision: revision };
    write('opencode.json', JSON.stringify({ agents: { plan: { description: 'Mine' } } }));
    assert.equal('conflict' in updateAgent('plan', { ...revert }, projectDir), true);
    assert.deepEqual(readJson(configPath).agents, { plan: { description: 'Mine' } });

    const agentPath = write('.opencode/agents/plan.md', '---\nmode: all\n---\n');
    assert.equal('conflict' in updateAgent('plan', { ...revert }, projectDir), true);
    assert.equal(fs.readFileSync(agentPath, 'utf8'), '---\nmode: all\n---\n');
  });

  test('finds a Markdown agent by the name it declares and keeps that name on save', async () => {
    const { getAgentSources, listDisabledAgents, updateAgent } = await loadConfig();
    const aliasPath = write('.opencode/agents/search.md', '---\nname: explore\n---\n');
    write('.opencode/agents/plan.md', '---\nname: my-plan\ndisabled: true\n---\n');
    assert.equal(getAgentSources('explore', projectDir).md.path, aliasPath);
    assert.equal(getAgentSources('plan', projectDir).md.exists, false);
    assert.deepEqual(listDisabledAgents(projectDir).map((agent) => agent.name), ['my-plan']);
    updateAgent('explore', { mode: 'all' }, projectDir);
    assert.deepEqual(readMd(aliasPath).frontmatter, { name: 'explore', mode: 'all' });
  });

  test('leaves a file whose indented frontmatter names another agent alone', async () => {
    const { deleteAgent, getAgentSources, updateAgent } = await loadConfig();
    const content = '---\n  name: my-plan\n  mode: primary\n---\n';
    const filePath = write('.opencode/agents/plan.md', content);
    assert.equal(getAgentSources('plan', projectDir).md.exists, false);
    assert.throws(() => deleteAgent('plan', projectDir));
    assert.equal(fs.readFileSync(filePath, 'utf8'), content);
    updateAgent('my-plan', { mode: 'all' }, projectDir);
    assert.deepEqual(readMd(filePath).frontmatter, { name: 'my-plan', mode: 'all' });
  });

  test('refuses a stale removal once a higher-priority file declares the same agent', async () => {
    const { deleteAgent, getAgentConfig, updateAgent } = await loadConfig();
    for (const base of [path.join(projectDir, '.opencode'), path.join(process.env.XDG_CONFIG_HOME ?? '', 'opencode')]) {
      const put = (file: string, content: string) => write(path.relative(projectDir, path.join(base, file)), content);
      const oldPath = put('agent/explore.md', '---\nmode: all\n---\n');
      const read = getAgentConfig('explore', projectDir);
      assert.equal(read.path, oldPath);
      const newPath = put('agents/custom.md', '---\nname: explore\nmode: primary\n---\n');
      const result = updateAgent('explore', { mode: null, removeIfEmpty: true, overrideRevision: read.revision }, projectDir);
      assert.equal('conflict' in result, true);
      assert.equal(getAgentConfig('explore', projectDir).path, newPath);
      assert.equal(fs.existsSync(oldPath), true);
      deleteAgent('explore', projectDir);
      assert.deepEqual([oldPath, newPath].map((file) => fs.existsSync(file)), [true, false]);
      deleteAgent('explore', projectDir);
    }
  });

  test('keeps a custom agent definition when clearing its last field does not ask to remove the override', async () => {
    const { getAgentConfig, updateAgent } = await loadConfig();
    const agentPath = write('.opencode/agents/reviewer.md', '---\ndescription: Reviewer\n---\n');

    updateAgent('reviewer', { description: null }, projectDir);

    assert.equal(fs.existsSync(agentPath), true);
    assert.equal(getAgentConfig('reviewer', projectDir).source, 'md');
  });

  test('writes plugin specs in the form OpenCode loads and refuses the rest', async () => {
    const { createPluginEntry } = await loadConfig();
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');

    createPluginEntry({ spec: 'https://github.com/owner/repo.git', scope: 'project' }, projectDir);
    assert.deepEqual(readJson(configPath).plugins, ['git+https://github.com/owner/repo.git']);

    assert.throws(
      () => createPluginEntry({ spec: 'https://example.com/plugin.tgz', scope: 'project' }, projectDir),
      { code: 'UNLOADABLE_SPEC' },
    );
    assert.deepEqual(readJson(configPath).plugins, ['git+https://github.com/owner/repo.git']);
  });
});
