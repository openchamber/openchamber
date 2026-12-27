import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';

// The path constants are frozen when the modules load, so point
// XDG_CONFIG_HOME at a scratch directory BEFORE importing them. Nothing in this
// file may touch the real ~/.config/opencode.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-entity-v2-'));
process.env.XDG_CONFIG_HOME = path.join(root, 'xdg');
delete process.env.OPENCODE_CONFIG;

const { parseMdFile } = await import('./markdown-files.js');
const { getAgentConfig, getAgentPermissions, getAgentSources, updateAgent, createAgent, deleteAgent, listDisabledAgents } = await import('./agents.js');
const { getCommandConfig, updateCommand } = await import('./commands.js');
const { getMcpConfig, listMcpConfigs, updateMcpConfig } = await import('./mcp.js');
const { getProviderSources, removeProviderConfig, upsertProviderConfig } = await import('./providers.js');

let projectDir;

function write(relativePath, content) {
  const filePath = path.join(projectDir, relativePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
  return filePath;
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

describe('entity modules speak OpenCode 2 shapes', () => {
  beforeEach(() => {
    projectDir = fs.mkdtempSync(path.join(root, 'project-'));
  });

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true });
    delete process.env.XDG_CONFIG_HOME;
  });

  it('counts the rules of a global opencode.jsonc beside opencode.json', () => {
    const globalDir = path.join(root, 'xdg', 'opencode');
    fs.mkdirSync(globalDir, { recursive: true });
    try {
      fs.writeFileSync(path.join(globalDir, 'opencode.json'), '{}');
      fs.writeFileSync(path.join(globalDir, 'opencode.jsonc'), '{ "permission": { "edit": "deny" } }');
      expect(getAgentPermissions('reviewer', projectDir).effective).toEqual([
        { action: 'edit', resource: '*', effect: 'deny', source: 'global' },
      ]);
    } finally {
      fs.rmSync(globalDir, { recursive: true, force: true });
    }
  });

  it('reads a v1 agent markdown file and answers the v2 shape', () => {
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
    expect(result.source).toBe('md');
    expect(result.legacy).toBe(true);
    expect(result.config).toEqual({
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

  it('rewrites a v1 agent file in place, at its own path, in v2 shape', () => {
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
    expect(result.path).toBe(agentPath);
    expect(fs.existsSync(path.join(projectDir, '.opencode', 'agents', 'reviewer.md'))).toBe(false);

    const parsed = parseMdFile(agentPath);
    expect(parsed.frontmatter).toEqual({
      description: 'Careful reviewer',
      request: { body: { temperature: 0.4 } },
      permissions: [{ action: 'shell', resource: '*', effect: 'ask' }],
    });
    expect(parsed.body).toBe('Old prompt.');
  });

  it('writes the permission rule array when the client sends a v1 map', () => {
    write('.opencode/agents/reviewer.md', '---\ndescription: Reviewer\n---\n\nPrompt.\n');

    updateAgent('reviewer', { permission: { task: 'deny', write: 'allow' } }, projectDir);

    const parsed = parseMdFile(path.join(projectDir, '.opencode', 'agents', 'reviewer.md'));
    expect(parsed.frontmatter.permissions).toEqual([
      { action: 'subagent', resource: '*', effect: 'deny' },
      { action: 'edit', resource: '*', effect: 'allow' },
    ]);
    expect(parsed.frontmatter.permission).toBeUndefined();
  });

  it('creates a new agent in the v2 agents directory', () => {
    createAgent('fresh', { description: 'Fresh', system: 'Do the thing.' }, projectDir, 'project');

    const created = path.join(projectDir, '.opencode', 'agents', 'fresh.md');
    expect(fs.existsSync(created)).toBe(true);
    expect(parseMdFile(created)).toEqual({
      frontmatter: { description: 'Fresh' },
      body: 'Do the thing.',
    });
  });

  it('moves a v1 JSON agent entry into the agents section of the same file', () => {
    const configPath = write('opencode.json', JSON.stringify({
      agent: {
        reviewer: { prompt: 'Old', permission: { bash: 'ask' } },
        other: { prompt: 'Untouched' },
      },
    }, null, 2));

    updateAgent('reviewer', { system: 'New' }, projectDir);

    const written = readJson(configPath);
    expect(written.agent).toEqual({ other: { prompt: 'Untouched' } });
    expect(written.agents.reviewer).toEqual({
      system: 'New',
      permissions: [{ action: 'shell', resource: '*', effect: 'ask' }],
    });
  });

  it('clears v1 fields at the v2 location they moved to', () => {
    const configPath = write('opencode.json', JSON.stringify({
      agent: { build: { variant: 'fast', temperature: 0.3, top_p: 0.8, mode: 'subagent' } },
    }, null, 2));

    // The client still names the v1 fields, but on a v2 entity `variant` is the
    // `#` suffix on `model` and `temperature`/`top_p` live in `request.body`.
    updateAgent('build', { variant: null, temperature: null, top_p: null }, projectDir);

    const written = readJson(configPath);
    expect(written.agent).toBeUndefined();
    expect(written.agents.build).toEqual({ mode: 'subagent' });
  });

  it('drops only the variant when a model is set', () => {
    write('.opencode/agents/reviewer.md', '---\nmodel: anthropic/claude-sonnet-4-5#high\n---\n\nPrompt.\n');

    updateAgent('reviewer', { variant: null }, projectDir);

    const parsed = parseMdFile(path.join(projectDir, '.opencode', 'agents', 'reviewer.md'));
    expect(parsed.frontmatter.model).toBe('anthropic/claude-sonnet-4-5');
  });

  it('reports global and agent rules in evaluation order', () => {
    write('opencode.json', JSON.stringify({
      permission: { edit: 'allow' },
      tools: { websearch: false },
    }, null, 2));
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
    expect(result.agent).toEqual([{ action: 'edit', resource: '*', effect: 'deny' }]);
    expect(result.effective).toEqual([
      { action: 'websearch', resource: '*', effect: 'deny', source: 'global' },
      { action: 'edit', resource: '*', effect: 'allow', source: 'global' },
      { action: 'edit', resource: '*', effect: 'deny', source: 'agent' },
    ]);
  });

  it('reads a v1 command file and rewrites it in place as subagent', () => {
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

    expect(getCommandConfig('review', projectDir).config).toEqual({
      description: 'Review',
      model: 'anthropic/claude-sonnet-4-5#high',
      subagent: true,
      template: 'Review the current changes.',
    });

    const result = updateCommand('review', { description: 'Review changes' }, projectDir);
    expect(result.path).toBe(commandPath);
    expect(parseMdFile(commandPath).frontmatter).toEqual({
      description: 'Review changes',
      model: 'anthropic/claude-sonnet-4-5#high',
      subagent: true,
    });
  });

  it('rewrites a v1 theme color as the hex OpenCode migrates it to', () => {
    const agentPath = write('.opencode/agent/tinted.md', [
      '---',
      'description: Tinted',
      'color: primary',
      '---',
      '',
      'Prompt.',
    ].join('\n'));

    updateAgent('tinted', { description: 'Still tinted' }, projectDir);

    // `primary` is not a v2 color; the native decoder would skip the whole file.
    expect(parseMdFile(agentPath).frontmatter).toEqual({ description: 'Still tinted', color: '#aaaaaa' });
  });

  it('answers the project v1 override when the user file already holds the v2 spelling', () => {
    const userConfigPath = path.join(process.env.XDG_CONFIG_HOME, 'opencode', 'opencode.json');
    fs.mkdirSync(path.dirname(userConfigPath), { recursive: true });
    fs.writeFileSync(userConfigPath, JSON.stringify({
      mcp: { servers: { docs: { type: 'remote', url: 'https://global.example.com/mcp' } } },
    }, null, 2), 'utf8');
    const projectConfigPath = write('.opencode/opencode.json', JSON.stringify({
      mcp: { docs: { type: 'remote', url: 'https://project.example.com/mcp', timeout: 5000 } },
    }, null, 2));

    try {
      expect(getMcpConfig('docs', projectDir)).toEqual(expect.objectContaining({
        url: 'https://project.example.com/mcp',
        scope: 'project',
        legacy: true,
      }));
      expect(listMcpConfigs(projectDir).find((entry) => entry.name === 'docs').url).toBe('https://project.example.com/mcp');

      updateMcpConfig('docs', { timeout: { catalog: 9000, execution: 9000 } }, projectDir);

      expect(readJson(projectConfigPath).mcp).toEqual({
        servers: { docs: { type: 'remote', url: 'https://project.example.com/mcp', timeout: { catalog: 9000, execution: 9000 } } },
      });
      expect(readJson(userConfigPath).mcp.servers.docs.url).toBe('https://global.example.com/mcp');
    } finally {
      fs.rmSync(userConfigPath, { force: true });
    }
  });

  it('lists servers from a global opencode.jsonc next to opencode.json and edits them in place', () => {
    const configDir = path.join(process.env.XDG_CONFIG_HOME, 'opencode');
    const jsonPath = path.join(configDir, 'opencode.json');
    const jsoncPath = path.join(configDir, 'opencode.jsonc');
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(jsonPath, JSON.stringify({ autoupdate: true }, null, 2), 'utf8');
    fs.writeFileSync(jsoncPath, [
      '{',
      '  // servers live only in the jsonc file',
      '  "mcp": { "servers": { "docs": { "type": "remote", "url": "https://docs.example.com/mcp" } } }',
      '}',
    ].join('\n'), 'utf8');

    try {
      expect(listMcpConfigs(projectDir).map((entry) => entry.name)).toContain('docs');
      expect(getMcpConfig('docs', projectDir)).toEqual(expect.objectContaining({ scope: 'user' }));

      updateMcpConfig('docs', { disabled: true }, projectDir);

      expect(getMcpConfig('docs', projectDir)).toEqual(expect.objectContaining({ disabled: true }));
      expect(readJson(jsonPath)).toEqual({ autoupdate: true });
    } finally {
      fs.rmSync(jsonPath, { force: true });
      fs.rmSync(jsoncPath, { force: true });
    }
  });

  it('deletes a user agent from whichever global file defines it', () => {
    const configDir = path.join(process.env.XDG_CONFIG_HOME, 'opencode');
    const files = ['opencode.json', 'opencode.jsonc'].map((name) => path.join(configDir, name));
    fs.mkdirSync(configDir, { recursive: true });
    try {
      fs.writeFileSync(files[0], '{ "agents": { "first": { "mode": "all" } } }');
      fs.writeFileSync(files[1], '{ "agents": { "second": { "mode": "all" } } }');
      deleteAgent('second', projectDir, 'user');
      deleteAgent('first', projectDir, 'user');
      expect(() => deleteAgent('second', projectDir, 'user')).toThrow('User agent second not found');
      for (const file of files) expect(fs.readFileSync(file, 'utf8')).not.toMatch(/first|second/);
    } finally {
      for (const file of files) fs.rmSync(file, { force: true });
    }
  });

  it('finds, edits and removes a provider from a global opencode.jsonc next to opencode.json in place', () => {
    const configDir = path.join(process.env.XDG_CONFIG_HOME, 'opencode');
    const jsonPath = path.join(configDir, 'opencode.json');
    const jsoncPath = path.join(configDir, 'opencode.jsonc');
    const jsonConfig = {
      providers: {
        w1: {
          name: 'w1',
          package: 'aisdk:@ai-sdk/openai-compatible',
          settings: { baseURL: 'https://w1.example.com/v1' },
          models: { m: { modelID: 'm', name: 'M' } },
        },
      },
    };
    fs.mkdirSync(configDir, { recursive: true });
    // Settings turned dots3 off, which it records in the primary file.
    fs.writeFileSync(jsonPath, JSON.stringify({ ...jsonConfig, disabled_providers: ['dots3', 'other'] }, null, 2), 'utf8');
    fs.writeFileSync(jsoncPath, [
      '{',
      '  // providers live only in the jsonc file',
      '  "providers": { "dots3": { "name": "dots3", "package": "aisdk:@ai-sdk/openai-compatible",',
      '    "settings": { "baseURL": "https://old.example.com/v1" }, "models": { "m": { "modelID": "m", "name": "M" } } } }',
      '}',
    ].join('\n'), 'utf8');

    try {
      const sources = getProviderSources('dots3', projectDir);
      expect(sources.sources.user).toEqual({ exists: true, path: jsoncPath });
      expect(sources.config.settings).toEqual({ baseURL: 'https://old.example.com/v1' });
      expect(getProviderSources('w1', projectDir).sources.user).toEqual({ exists: true, path: jsonPath });
      expect(getProviderSources('new-llm', projectDir).sources.user).toEqual({ exists: false, path: jsonPath });

      const result = upsertProviderConfig('dots3', {
        name: 'dots3',
        npm: '@ai-sdk/openai-compatible',
        settings: { baseURL: 'https://new.example.com/v1' },
        models: { m: { name: 'M' } },
      }, projectDir, 'user', { hasStoredAuth: true });

      expect(result.path).toBe(jsoncPath);
      expect(fs.readFileSync(jsoncPath, 'utf8')).toContain('// providers live only in the jsonc file');
      expect(getProviderSources('dots3', projectDir).config.settings).toEqual({ baseURL: 'https://new.example.com/v1' });
      expect(readJson(jsonPath)).toEqual({ ...jsonConfig, disabled_providers: ['other'] });

      expect(removeProviderConfig('dots3', projectDir, 'user')).toBe(true);
      expect(getProviderSources('dots3', projectDir).sources.user.exists).toBe(false);
      expect(readJson(jsonPath)).toEqual({ ...jsonConfig, disabled_providers: ['other'] });
    } finally {
      fs.rmSync(jsonPath, { force: true });
      fs.rmSync(jsoncPath, { force: true });
    }
  });

  it('reads a v1 mcp entry and rewrites it under mcp.servers in the same file', () => {
    const configPath = write('opencode.json', JSON.stringify({
      mcp: {
        playwright: { type: 'local', command: ['npx', '@playwright/mcp'], enabled: true, timeout: 30000 },
      },
    }, null, 2));

    expect(getMcpConfig('playwright', projectDir)).toEqual(expect.objectContaining({
      name: 'playwright',
      type: 'local',
      disabled: false,
      timeout: { catalog: 30000, execution: 30000 },
      legacy: true,
    }));

    updateMcpConfig('playwright', { disabled: true }, projectDir);

    const written = readJson(configPath);
    expect(written.mcp.playwright).toBeUndefined();
    expect(written.mcp.servers.playwright).toEqual({
      type: 'local',
      command: ['npx', '@playwright/mcp'],
      disabled: true,
      timeout: { catalog: 30000, execution: 30000 },
    });
  });

  const revert = (name, updates, overrideRevision) =>
    updateAgent(name, updates, projectDir, { removeIfEmpty: true, overrideRevision });

  it('removes a built-in agent override when its last field is cleared', () => {
    const untouched = getAgentConfig('build', projectDir);
    expect(untouched).toMatchObject({ source: 'none', builtInMode: 'primary' });

    const written = updateAgent('build', { mode: 'subagent' }, projectDir, { overrideRevision: untouched.revision });
    const overridePath = path.join(process.env.XDG_CONFIG_HOME, 'opencode', 'agents', 'build.md');
    expect(written.path).toBe(overridePath);
    expect(getAgentConfig('build', projectDir)).toMatchObject({
      config: { mode: 'subagent' }, builtInMode: 'primary', revision: written.revision,
    });

    expect(revert('build', { mode: null }, written.revision)).toMatchObject({ source: 'none', revision: untouched.revision });
    expect(fs.existsSync(overridePath)).toBe(false);
  });

  it('removes only the cleared JSON agent entry, whatever its neighbors changed to', () => {
    const configPath = write('opencode.json', JSON.stringify({
      agents: { plan: { description: 'Plan carefully' }, build: { mode: 'primary' } },
    }, null, 2));
    const { revision } = getAgentConfig('plan', projectDir);
    write('opencode.json', JSON.stringify({
      agents: { plan: { description: 'Plan carefully' }, build: { mode: 'all' }, reviewer: { mode: 'subagent' } },
    }, null, 2));

    revert('plan', { description: null }, revision);

    expect(readJson(configPath).agents).toEqual({ build: { mode: 'all' }, reviewer: { mode: 'subagent' } });
    expect(getAgentConfig('plan', projectDir).source).toBe('none');
  });

  it('keeps a Markdown or JSON override that was replaced after the form read it', () => {
    const agentPath = write('.opencode/agents/explore.md', '---\nmode: all\n---\n');
    const markdown = getAgentConfig('explore', projectDir).revision;
    write('.opencode/agents/explore.md', '---\ndescription: Mine\n---\n');
    expect(revert('explore', { mode: null, description: null }, markdown)).toMatchObject({ conflict: true });
    expect(fs.readFileSync(agentPath, 'utf8')).toBe('---\ndescription: Mine\n---\n');

    const configPath = write('opencode.json', JSON.stringify({ agents: { plan: { mode: 'all' } } }));
    const json = getAgentConfig('plan', projectDir).revision;
    write('opencode.json', JSON.stringify({ agents: { plan: { description: 'Mine' } } }));
    expect(revert('plan', { mode: null, description: null }, json)).toMatchObject({ conflict: true });
    expect(readJson(configPath).agents).toEqual({ plan: { description: 'Mine' } });
  });

  it('never removes a higher-priority override that appeared after the form read another one', () => {
    write('opencode.json', JSON.stringify({ agents: { explore: { mode: 'all' } } }));
    const read = getAgentConfig('explore', projectDir);
    expect(read.builtInMode).toBe('subagent');
    const agentPath = write('.opencode/agents/explore.md', '---\nmode: primary\n---\n');

    expect(getAgentConfig('explore', projectDir).builtInMode).toBeUndefined();
    expect(revert('explore', { mode: null }, read.revision)).toMatchObject({ conflict: true });
    expect(fs.existsSync(agentPath)).toBe(true);

    const written = updateAgent('explore', { mode: 'all' }, projectDir, { overrideRevision: read.revision });
    expect(written.revision).toBeNull();
  });

  it('finds a Markdown agent by the name it declares, and keeps that name and the file', () => {
    const aliasPath = write('.opencode/agents/search.md', '---\nname: explore\ndescription: My explorer\n---\n');
    const otherPath = write('.opencode/agents/plan.md', '---\nname: my-plan\ndisabled: true\n---\n');
    const otherContent = fs.readFileSync(otherPath, 'utf8');

    expect(getAgentSources('explore', projectDir).md).toMatchObject({ exists: true, path: aliasPath, legacy: false });
    expect(getAgentSources('search', projectDir).md.exists).toBe(false);
    expect(getAgentSources('plan', projectDir).md.exists).toBe(false);
    expect(listDisabledAgents(projectDir).map((agent) => agent.name)).toEqual(['my-plan']);

    updateAgent('explore', { mode: 'all' }, projectDir);
    expect(parseMdFile(aliasPath).frontmatter).toEqual({ name: 'explore', description: 'My explorer', mode: 'all' });
    expect(() => deleteAgent('plan', projectDir)).toThrow();
    expect(() => createAgent('plan', { mode: 'all' }, projectDir, 'project')).toThrow();
    expect(fs.readFileSync(otherPath, 'utf8')).toBe(otherContent);
  });

  it.each([
    ['indented', '---\n  name: my-plan\n  mode: primary\n---\n'],
    ['flow-style', '---\n{ name: my-plan, mode: primary }\n---\n'],
  ])('reads a declared name from %s frontmatter', (_style, content) => {
    const filePath = write('.opencode/agents/plan.md', content);

    expect(getAgentSources('plan', projectDir).md.exists).toBe(false);
    updateAgent('plan', { mode: 'all' }, projectDir);
    expect(() => deleteAgent('plan', projectDir, 'project')).toThrow();
    expect(fs.readFileSync(filePath, 'utf8')).toBe(content);
    deleteAgent('plan', projectDir, 'user');

    updateAgent('my-plan', { mode: 'all' }, projectDir);
    expect(parseMdFile(filePath).frontmatter).toEqual({ name: 'my-plan', mode: 'all' });
    deleteAgent('my-plan', projectDir);
    expect(fs.existsSync(filePath)).toBe(false);
  });

  it('keeps agent file reads linear when the agent list asks for every agent', () => {
    const names = Array.from({ length: 20 }, (_, index) => `team-${index % 4}/agent-${index}`);
    for (const name of names) write(`.opencode/agents/${name}.md`, `---\ndescription: ${name}\n---\n`);
    const reads = vi.spyOn(fs, 'readFileSync');
    try {
      for (const name of names) expect(getAgentSources(name, projectDir).md.exists).toBe(true);
      const agentFileReads = reads.mock.calls.filter(([file]) => String(file).startsWith(projectDir) && String(file).endsWith('.md'));
      expect(agentFileReads.length).toBeGreaterThanOrEqual(names.length);
      expect(agentFileReads.length).toBeLessThanOrEqual(3 * names.length);
    } finally {
      reads.mockRestore();
    }
  });

  it('finds an agent by the name its file declares after a rewrite that puts back its modification time', () => {
    const filePath = write('.opencode/agents/helper.md', '---\nname: alpha\n---\n');
    const mtime = 1_700_000_000;
    fs.utimesSync(filePath, mtime, mtime);
    expect(getAgentSources('alpha', projectDir).md.path).toBe(filePath);
    const before = fs.statSync(filePath, { bigint: true });

    // Like cp -p or rsync -a; repeated until the coarse file clock moves the change time.
    let after = before;
    const deadline = Date.now() + 5000;
    while (after.ctimeNs === before.ctimeNs && Date.now() < deadline) {
      fs.writeFileSync(filePath, '---\nname: bravo\n---\n');
      fs.utimesSync(filePath, mtime, mtime);
      after = fs.statSync(filePath, { bigint: true });
    }
    expect([after.ino, after.size, after.mtimeNs]).toEqual([before.ino, before.size, before.mtimeNs]);
    expect(after.ctimeNs).not.toBe(before.ctimeNs);
    expect(getAgentSources('alpha', projectDir).md.exists).toBe(false);
    expect(getAgentSources('bravo', projectDir).md.path).toBe(filePath);
  });

  it('finds an agent by its declared name after a failed read of its file', () => {
    const filePath = write('.opencode/agents/helper.md', '---\nname: alpha\n---\n');
    const readFileSync = fs.readFileSync;
    let failed = false;
    const reads = vi.spyOn(fs, 'readFileSync').mockImplementation((file, ...rest) => {
      if (file !== filePath || failed) return readFileSync(file, ...rest);
      failed = true;
      throw Object.assign(new Error('resource busy'), { code: 'EBUSY' });
    });
    try {
      expect(getAgentSources('alpha', projectDir).md.exists).toBe(false);
      expect(getAgentSources('alpha', projectDir).md.path).toBe(filePath);
    } finally {
      reads.mockRestore();
    }
  });

  it.each([
    ['project', 'agent/explore.md', 'agents/custom.md'],
    ['user', 'agent/explore.md', 'agents/custom.md'],
    ['project', 'agents/explore.md', 'agents/search.md'],
  ])('a %s file that outranks %s by its declared name (%s) refuses the stale removal', (scope, oldFile, newFile) => {
    const base = scope === 'project' ? path.join(projectDir, '.opencode') : path.join(process.env.XDG_CONFIG_HOME, 'opencode');
    const put = (file, content) => write(path.relative(projectDir, path.join(base, file)), content);
    const oldPath = put(oldFile, '---\nmode: all\n---\n');
    const read = getAgentConfig('explore', projectDir);
    expect(read.path).toBe(oldPath);

    const newPath = put(newFile, '---\nname: explore\nmode: primary\n---\n');
    expect(getAgentConfig('explore', projectDir).path).toBe(newPath);
    expect(revert('explore', { mode: null }, read.revision)).toMatchObject({ conflict: true });
    expect([oldPath, newPath].map((file) => fs.existsSync(file))).toEqual([true, true]);

    deleteAgent('explore', projectDir);
    expect([oldPath, newPath].map((file) => fs.existsSync(file))).toEqual([true, false]);
    deleteAgent('explore', projectDir);
  });

  it('finds an agent through a linked file and a linked folder', () => {
    const shared = write('shared/reviewer.md', '---\nmode: all\n---\n');
    const agents = path.dirname(write('.opencode/agents/other.md', '---\nmode: all\n---\n'));
    fs.symlinkSync(shared, path.join(agents, 'linked.md'));
    fs.symlinkSync(path.dirname(shared), path.join(agents, 'team'), 'junction');
    fs.symlinkSync(agents, path.join(agents, 'loop'), 'junction');

    expect(getAgentConfig('linked', projectDir).path).toBe(path.join(agents, 'linked.md'));
    expect(getAgentConfig('team/reviewer', projectDir).path).toBe(path.join(agents, 'team', 'reviewer.md'));
  });

  it('keeps a custom agent definition when clearing its last field does not ask to remove the override', () => {
    const agentPath = write('.opencode/agents/reviewer.md', '---\ndescription: Reviewer\n---\n');

    updateAgent('reviewer', { description: null }, projectDir);

    expect(fs.existsSync(agentPath)).toBe(true);
    expect(getAgentConfig('reviewer', projectDir).source).toBe('md');
  });

  it('lists agents switched off in files and config sections, and forgets them once enabled', () => {
    write('.opencode/agents/incident.md', ['---', 'description: Incident response', 'disabled: true', '---', '', 'Handle incidents.'].join('\n'));
    write('.opencode/agents/ops/oncall.md', ['---', 'disable: true', '---', '', 'On call.'].join('\n'));
    write('.opencode/agents/reviewer.md', ['---', 'description: Reviewer', '---', '', 'Review.'].join('\n'));
    write('opencode.json', JSON.stringify({ agents: { plan: { disabled: true }, build: { color: '#112233' } } }));

    expect(listDisabledAgents(projectDir).map((agent) => agent.name)).toEqual(['incident', 'ops/oncall', 'plan']);
    expect(listDisabledAgents(projectDir)[0]).toMatchObject({ name: 'incident', scope: 'project', description: 'Incident response' });

    updateAgent('incident', { disabled: null }, projectDir);
    updateAgent('plan', { disabled: null }, projectDir);
    expect(listDisabledAgents(projectDir).map((agent) => agent.name)).toEqual(['ops/oncall']);
    expect(getAgentConfig('incident', projectDir).config.description).toBe('Incident response');
  });
});
