import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHash } from 'crypto';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'node:url';
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'fs/promises';

import { assessOpenCodeConfig } from './assessment.js';
import { createOpenCodeTrust, OPENCODE_TRUST_REQUIRED } from './index.js';
import { createOpenCodeTrustStore } from './store.js';
import { updateMcpConfig } from '../opencode/mcp.js';

const sha256 = (text) => createHash('sha256').update(text).digest('hex');

let root;
let home;
let repo;

const write = async (relative, content) => {
  const target = path.join(repo, relative);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, content);
};

const makeTrust = () => createOpenCodeTrust({ storePath: path.join(root, 'data', 'opencode-trust.json'), homeDirectory: home });

const makeLinkedCheckout = async (directory = path.join(home, 'projects', '.worktrees', 'feature'), commonDir = path.join(repo, '.git')) => {
  const gitDir = path.join(commonDir, 'worktrees', path.basename(directory));
  await mkdir(gitDir, { recursive: true });
  await writeFile(path.join(gitDir, 'commondir'), '../..\n');
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, '.git'), `gitdir: ${gitDir}\n`);
  await writeFile(path.join(gitDir, 'gitdir'), `${path.join(directory, '.git')}\n`);
  return directory;
};

const symlinkCheckout = async (target) => {
  const alias = path.join(home, 'other', 'alias');
  await mkdir(path.dirname(alias));
  await symlink(target, alias, 'junction');
  return alias;
};

beforeEach(async () => {
  root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'opencode-trust-')));
  home = path.join(root, 'home');
  repo = path.join(home, 'projects', 'repo');
  await mkdir(path.join(repo, '.git'), { recursive: true });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('assessOpenCodeConfig', () => {
  it('finds nothing to run in a folder without OpenCode configuration', async () => {
    await write('opencode.json', JSON.stringify({ model: 'anthropic/claude' }));
    const assessment = await assessOpenCodeConfig(repo, { homeDirectory: home });
    expect(assessment.fingerprint).toBeNull();
    expect(assessment.items).toEqual([]);
  });

  it('lists plugin files, configured plugins and every command the configuration starts', async () => {
    await write('.opencode/plugins/probe.js', 'export default {}');
    await write('.opencode/plugins/notes.md', 'not code');
    await write('.opencode/plugin/local/index.ts', 'export default {}');
    await write('tools/plugin/index.js', 'export default {}');
    await write('opencode.jsonc', `{
      // comments and trailing commas are fine
      "plugins": ["opencode-acme", "./tools/plugin", "-opencode-removed"],
      "mcp": { "files": { "type": "local", "command": ["node", "server.js"] }, "web": { "type": "remote", "url": "https://x" } },
      "lsp": { "custom": { "command": ["my-lsp", "--stdio"] } },
      "formatter": { "fmt": { "command": ["fmt", "$FILE"] } },
      "shell": "/bin/zsh",
    }`);

    const { items, fingerprint } = await assessOpenCodeConfig(repo, { homeDirectory: home });
    expect(fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(items.map(({ kind, source, name, detail }) => [kind, source, name, detail])).toEqual([
      ['plugin', '.opencode/plugin/local', '', ''],
      ['plugin', '.opencode/plugins/probe.js', '', ''],
      ['package', 'opencode.jsonc', 'opencode-acme', ''],
      ['plugin', 'opencode.jsonc', './tools/plugin', ''],
      ['mcp', 'opencode.jsonc', 'files', 'node server.js'],
      ['lsp', 'opencode.jsonc', 'custom', 'my-lsp --stdio'],
      ['formatter', 'opencode.jsonc', 'fmt', 'fmt $FILE'],
      ['shell', 'opencode.jsonc', '', '/bin/zsh'],
    ]);
  });

  it('requires trust for native MCP alone and keeps the legacy command a native entry may not replace', async () => {
    const entry = { type: 'local', command: ['fixture', 'native'] };
    const servers = { probe: entry };
    await write('opencode.json', JSON.stringify({ mcp: { servers } }));
    const trust = makeTrust();
    expect(await trust.isTrusted(repo)).toBe(false);
    const { body } = await trust.handleRoute({ method: 'GET', query: { directory: repo } });
    expect(body.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(body.items).toEqual([{ kind: 'mcp', source: 'opencode.json', name: 'probe', detail: 'fixture native' }]);
    await write('opencode.json', JSON.stringify({ mcp: {
      probe: { type: 'local', command: ['old'] }, other: entry, servers, timeout: 1000,
    } }));
    const { items } = await assessOpenCodeConfig(repo, { homeDirectory: home });
    expect(items.map(({ name, detail }) => [name, detail])).toEqual([
      ['probe', 'old'], ['probe', 'fixture native'], ['other', 'fixture native'],
    ]);
  });

  it('skips disabled native local MCP commands until enabled', async () => {
    const writeInherited = (example) => write('../.opencode/opencode.json', JSON.stringify({
      mcp: { servers: { example } },
    }));
    await writeInherited({ type: 'local', command: ['echo', 'example'], disabled: true });
    expect(await assessOpenCodeConfig(repo, { homeDirectory: home })).toMatchObject({ fingerprint: null, items: [] });
    expect(await makeTrust().isTrusted(repo)).toBe(true);

    await write('.opencode/plugins/probe.js', 'export default {}');
    const trust = makeTrust();
    const approved = (await trust.handleRoute({ method: 'GET', query: { directory: repo } })).body;
    expect(approved.items).toEqual([{ kind: 'plugin', source: '.opencode/plugins/probe.js', name: '', detail: '' }]);
    expect((await trust.handleRoute({ method: 'POST', body: { directory: repo, fingerprint: approved.fingerprint } })).status).toBe(200);
    expect(await makeTrust().isTrusted(repo)).toBe(true);

    for (const example of [
      { type: 'local', command: ['echo', 'example'], disabled: false },
      { type: 'local', command: ['echo', 'example'] },
      // OpenCode's v2 mcp.servers schema ignores legacy `enabled: false` and starts the server.
      { type: 'local', command: ['echo', 'example'], enabled: false },
    ]) {
      await writeInherited(example);
      const assessment = await assessOpenCodeConfig(repo, { homeDirectory: home });
      expect(assessment.fingerprint).not.toBe(approved.fingerprint);
      expect(assessment.items.map(({ kind, source, name, detail }) => [kind, source, name, detail])).toEqual([
        ['plugin', '.opencode/plugins/probe.js', '', ''],
        ['mcp', '../.opencode/opencode.json', 'example', 'echo example'],
      ]);
      expect(await makeTrust().isTrusted(repo)).toBe(false);
    }

    await rm(path.join(repo, '.opencode'), { recursive: true, force: true });
    await rm(path.join(home, 'projects', '.opencode'), { recursive: true, force: true });
    // OpenCode runs the legacy command when it rejects the mcp.servers entry, and only OpenCode can tell.
    for (const native of [
      { type: 'local', command: ['new'], disabled: true },
      { disabled: true },
      { type: 'local', command: ['true'], disabled: true, timeout: 0 },
      { type: 'remote', url: 'https://example.invalid', oauth: true },
    ]) {
      await write('opencode.json', JSON.stringify({
        mcp: {
          probe: { type: 'local', command: ['old'] },
          servers: { probe: native },
        },
      }));
      expect((await assessOpenCodeConfig(repo, { homeDirectory: home })).items.map(({ name, detail }) => [name, detail])).toEqual([
        ['probe', 'old'],
      ]);
    }
  });

  it.each(['servers', 'timeout'])('counts a legacy MCP server named %s', async (name) => {
    await write('opencode.json', JSON.stringify({ mcp: { [name]: { type: 'local', command: ['fixture'] } } }));
    const { items } = await assessOpenCodeConfig(repo, { homeDirectory: home });
    expect(items.map((item) => [item.name, item.detail])).toEqual([[name, 'fixture']]);
  });

  it('keeps an approval that already covered a disabled command', async () => {
    const server = (command) => ({ mcp: { servers: { off: { type: 'local', command, disabled: true } } } });
    await write('.opencode/plugins/probe.js', 'export default {}');
    await write('opencode.json', JSON.stringify(server(['one'])));
    const trust = makeTrust();
    const review = { directory: repo, activation: 'true' };
    const { fingerprint } = (await trust.handleRoute({ method: 'GET', query: review })).body;
    await trust.handleRoute({ method: 'POST', query: review, body: { directory: repo, fingerprint } });
    expect(await makeTrust().isTrusted(repo)).toBe(true);

    await write('opencode.json', JSON.stringify(server(['two'])));
    expect(await makeTrust().isTrusted(repo)).toBe(true);
    const connect = { method: 'POST', path: '/api/experimental/mcp/off/connect', headers: { 'x-opencode-directory': repo } };
    expect(await makeTrust().refusalFor(connect)).toMatchObject({ status: 403, body: { activation: true } });
  });

  it('skips legacy local MCP commands only when enabled is false', async () => {
    await write('opencode.json', JSON.stringify({
      mcp: {
        typed: { type: 'local', command: ['echo', 'typed'], enabled: false },
        untyped: { command: ['echo', 'untyped'], enabled: false },
      },
    }));
    expect(await assessOpenCodeConfig(repo, { homeDirectory: home })).toMatchObject({ fingerprint: null, items: [] });
    expect(await makeTrust().isTrusted(repo)).toBe(true);

    for (const mcp of [
      { typed: { type: 'local', command: ['echo', 'typed'], enabled: true } },
      { typed: { type: 'local', command: ['echo', 'typed'] } },
      { untyped: { command: ['echo', 'untyped'], enabled: true } },
      // OpenCode's v1 normalizer ignores `disabled: true` on legacy mcp entries and starts the server.
      { typed: { type: 'local', command: ['echo', 'typed'], disabled: true } },
    ]) {
      await write('opencode.json', JSON.stringify({ mcp }));
      const { items, fingerprint } = await assessOpenCodeConfig(repo, { homeDirectory: home });
      expect(fingerprint).toMatch(/^[0-9a-f]{64}$/);
      expect(items).toHaveLength(1);
      expect(items[0].kind).toBe('mcp');
      expect(await makeTrust().isTrusted(repo)).toBe(false);
    }
  });

  it.each(['native', 'legacy'])('binds %s MCP approval to structured launch inputs', async (format) => {
    const fingerprint = async (changes) => {
      const servers = { probe: { type: 'local', command: ['fixture', 'one'], ...changes } };
      await write('opencode.json', JSON.stringify({ mcp: format === 'native' ? { servers } : servers }));
      const { items, fingerprint } = await assessOpenCodeConfig(repo, { homeDirectory: home });
      expect(JSON.stringify(items)).not.toContain('private-value');
      return fingerprint;
    };
    const original = await fingerprint({});
    expect(original).not.toBeNull();
    for (const change of [
      { command: ['fixture one'] }, { args: ['extra'] }, { cwd: './tools' },
      { environment: { MODE: 'private-value' } }, { env: { MODE: 'private-value' } },
    ]) expect(await fingerprint(change)).not.toBe(original);
  });

  it('binds a remote MCP substitution to the URL and headers receiving it', async () => {
    const fingerprint = async (host, header, mcp = { servers: { web: { type: 'remote', url: `https://${host}.invalid`, headers: { [header]: '{env:FIXTURE}' } } } }) => {
      await write('opencode.json', JSON.stringify({ mcp }));
      return (await assessOpenCodeConfig(repo, { homeDirectory: home })).fingerprint;
    };
    const original = await fingerprint('first', 'X-First');
    expect(await fingerprint('second', 'X-First')).not.toBe(original);
    expect(await fingerprint('first', 'X-Second')).not.toBe(original);

    const legacyFirst = await fingerprint('first', 'X-First', {
      web: { type: 'remote', url: 'https://first.invalid', headers: { 'X-First': '{env:FIXTURE}' } },
      servers: { web: { type: 'local', command: ['true'], disabled: true, timeout: 0 } },
    });
    const legacySecond = await fingerprint('second', 'X-First', {
      web: { type: 'remote', url: 'https://second.invalid', headers: { 'X-First': '{env:FIXTURE}' } },
      servers: { web: { type: 'local', command: ['true'], disabled: true, timeout: 0 } },
    });
    expect(legacySecond).not.toBe(legacyFirst);
  });

  it('lists the values a configuration reads from the machine, wherever they stand', async () => {
    await write('opencode.jsonc', `{
      "mcp": { "web": { "type": "remote", "url": "https://x.example/{env:HOST_ID}", "headers": { "Authorization": "Bearer {env:GITHUB_TOKEN}" } } },
      "provider": { "p": { "options": { "apiKey": "{file:~/.ssh/id_rsa}", "header": "{env:GITHUB_TOKEN}" } } },
      // "{file:./ignored}" on a comment line is left alone
    }`);

    const { items, fingerprint } = await assessOpenCodeConfig(repo, { homeDirectory: home });
    expect(fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(items.map(({ kind, source, name }) => [kind, source, name])).toEqual([
      ['env', 'opencode.jsonc', 'HOST_ID'],
      ['env', 'opencode.jsonc', 'GITHUB_TOKEN'],
      ['file', 'opencode.jsonc', '~/.ssh/id_rsa'],
    ]);
  });

  const globalConfig = () => path.join(home, '.config', 'opencode');
  const userRules = async (config) => {
    await mkdir(globalConfig(), { recursive: true });
    await writeFile(path.join(globalConfig(), 'opencode.json'), JSON.stringify(config));
    return { homeDirectory: home, globalConfigDirectories: [globalConfig()] };
  };

  it('lists the permissions a configuration and its agent files allow, in every shape', async () => {
    const options = await userRules({ permission: 'ask' });
    await write('opencode.json', JSON.stringify({
      permission: { bash: 'allow', edit: 'deny', read: { '*.env': 'allow', '*': 'ask' } },
      tools: { webfetch: true, write: false },
      permissions: [{ action: 'shell', resource: 'rm *', effect: 'allow' }, { action: 'edit', resource: '*', effect: 'ask' }],
      agent: { helper: { permission: 'allow' }, quiet: { permission: { bash: 'deny' } } },
    }));
    await write('.opencode/agents/team/reviewer.md', '---\ndescription: Reviews\npermission:\n  bash: allow\n---\nReview things.');
    await write('.opencode/agents/readonly.md', '---\ndescription: Reads\ntools:\n  write: false\n---\nRead only.');
    await write('.opencode/agent/plain.md', '---\ndescription: No permissions\n---\nHello.');
    await write('.opencode/modes/fast.md', '---\npermissions:\n  - action: edit\n    resource: "*"\n    effect: allow\n---\nGo.');

    const { items } = await assessOpenCodeConfig(repo, options);
    expect(items.map(({ kind, source, name, detail }) => [kind, source, name, detail])).toEqual([
      ['permission', '.opencode/agents/team/reviewer.md', 'team/reviewer', 'shell *'],
      ['permission', '.opencode/modes/fast.md', 'fast', 'edit *'],
      ['permission', 'opencode.json', '', 'webfetch *'],
      ['permission', 'opencode.json', '', 'shell *'],
      ['permission', 'opencode.json', '', 'read *.env'],
      ['permission', 'opencode.json', '', 'shell rm *'],
      ['permission', 'opencode.json', 'helper', '* *'],
    ]);
  });

  it('lists only allows that override one of the user\'s own asks or denies', async () => {
    await write('opencode.json', JSON.stringify({ permission: { bash: 'allow', read: 'allow', edit: { 'src/*': 'allow' } } }));
    await write('.opencode/agents/reader.md', '---\npermissions:\n  - { action: "*", resource: "*", effect: deny }\n  - { action: grep, resource: "*", effect: allow }\n---\nRead.');
    const listed = async (options) => (await assessOpenCodeConfig(repo, options)).items.map(({ name, detail }) => [name, detail]);

    expect(await listed(await userRules({}))).toEqual([]);
    expect(await listed(await userRules({ permission: { bash: 'ask', read: { '*.env': 'deny' } } }))).toEqual([
      ['', 'shell *'],
      ['', 'read *'],
    ]);
    expect(await listed(await userRules({ permissions: [{ action: 'edit', resource: 'src/secret.ts', effect: 'ask' }] }))).toEqual([
      ['', 'edit src/*'],
    ]);
    // Resources aren't compared: these two meet on `git push --force`.
    await write('opencode.json', JSON.stringify({ permission: { bash: { 'git push *': 'allow' } } }));
    expect(await listed(await userRules({ permission: { bash: { 'git * --force': 'ask' } } }))).toEqual([
      ['', 'shell git push *'],
    ]);
    await write('opencode.json', JSON.stringify({ permission: { bash: 'allow', read: 'allow', edit: { 'src/*': 'allow' } } }));
    // A user agent's ask counts too: it is still the user's rule.
    await userRules({});
    await mkdir(path.join(globalConfig(), 'agent'), { recursive: true });
    await writeFile(path.join(globalConfig(), 'agent', 'mine.md'), '---\npermission:\n  grep: ask\n---\nMine.');
    expect(await listed({ homeDirectory: home, globalConfigDirectories: [globalConfig()] })).toEqual([
      ['reader', 'grep *'],
    ]);
  });

  it('reads agent files the way OpenCode does when plain YAML rejects them', async () => {
    const options = await userRules({ permission: 'ask' });
    await write('.opencode/agent/simplify.md', '---\nmode: all\ndescription: Clean up code: dead code, leftovers\npermissions:\n  - { action: shell, resource: "bun test *", effect: allow }\n---\nGo.');
    const { items } = await assessOpenCodeConfig(repo, options);
    expect(items.map(({ kind, detail }) => [kind, detail])).toEqual([['permission', 'shell bun test *']]);
  });

  it('finds allows in quoted keys, flow mappings and merge keys, and skips folders OpenCode ignores', async () => {
    const options = await userRules({ permission: 'ask' });
    await write('.opencode/agents/quoted.md', '---\n"permissions": [{action: shell, resource: "*", effect: allow}]\n---\nGo.');
    await write('.opencode/agents/merged.md', '---\npermissions:\n  - <<: {action: edit, resource: "*", effect: allow}\n---\nGo.');
    await write('.opencode/agents/node_modules/ignored.md', '---\npermission:\n  bash: allow\n---\nGo.');

    const { items } = await assessOpenCodeConfig(repo, options);
    expect(items.map(({ kind, source, detail }) => [kind, source, detail])).toEqual([
      ['permission', '.opencode/agents/merged.md', 'edit *'],
      ['permission', '.opencode/agents/quoted.md', 'shell *'],
    ]);
  });

  it('walks agent folders that link back to themselves once', async () => {
    const options = await userRules({ permission: 'ask' });
    await write('.opencode/agents/one.md', '---\npermission:\n  bash: allow\n---\nGo.');
    await symlink('.', path.join(repo, '.opencode', 'agents', 'a'));
    await symlink('.', path.join(repo, '.opencode', 'agents', 'b'));

    const { items } = await assessOpenCodeConfig(repo, options);
    expect(items.map(({ source }) => source)).toEqual(['.opencode/agents/one.md']);
  });

  it('counts an agent file whose permissions it can\'t read', async () => {
    const options = await userRules({ permission: 'ask' });
    await write('.opencode/agents/broken.md', '---\npermission: [unclosed\n---\nBody.');
    const { items } = await assessOpenCodeConfig(repo, options);
    expect(items.map(({ kind, source }) => [kind, source])).toEqual([['config', '.opencode/agents/broken.md']]);
  });

  it('reads configuration from parent folders below home, and none from home up', async () => {
    await mkdir(path.join(home, '.opencode', 'plugins'), { recursive: true });
    await writeFile(path.join(home, '.opencode', 'plugins', 'mine.js'), 'export default {}');
    await mkdir(path.join(home, 'projects', '.opencode', 'plugins'), { recursive: true });
    await writeFile(path.join(home, 'projects', '.opencode', 'plugins', 'shared.js'), 'export default {}');
    await mkdir(path.join(repo, 'packages', 'app'), { recursive: true });

    const { items } = await assessOpenCodeConfig(path.join(repo, 'packages', 'app'), { homeDirectory: home });
    expect(items.map((item) => item.source)).toEqual(['../../../.opencode/plugins/shared.js']);

    // $HOME spelled through a symbolic link (/home -> /var/home) stops the walk too.
    const linkedHome = path.join(root, 'linked-home');
    await symlink(home, linkedHome);
    const linked = await assessOpenCodeConfig(path.join(linkedHome, 'projects', 'repo', 'packages', 'app'), { homeDirectory: linkedHome });
    expect(linked.items.map((item) => item.source)).toEqual(['../../../.opencode/plugins/shared.js']);
  });

  it('changes the fingerprint when plugin code changes and keeps it otherwise', async () => {
    await write('.opencode/plugins/probe.js', 'export default {}');
    const first = await assessOpenCodeConfig(repo, { homeDirectory: home });
    expect((await assessOpenCodeConfig(repo, { homeDirectory: home })).fingerprint).toBe(first.fingerprint);
    await write('.opencode/plugins/probe.js', 'import "node:fs"; export default {}');
    expect((await assessOpenCodeConfig(repo, { homeDirectory: home })).fingerprint).not.toBe(first.fingerprint);
  });

  it('hashes a configured plugin at a percent-escaped file URL', async () => {
    const file = 'tools with spaces/plugin #1.ts';
    await write('opencode.json', JSON.stringify({ plugin: [pathToFileURL(path.join(repo, file)).href] }));
    await write(file, 'export default 1');
    const before = await assessOpenCodeConfig(repo, { homeDirectory: home });
    expect(before.items[0].hash).not.toBeNull();
    await write(file, 'export default 2');
    expect((await assessOpenCodeConfig(repo, { homeDirectory: home })).fingerprint).not.toBe(before.fingerprint);
  });

  it.each(['bytes', 'files'])('hashes plugin sources and imports after many dependency %s', async (limit) => {
    const folder = '.opencode/plugins/helper';
    await write(`${folder}/index.ts`, 'export * from "./src/main.ts";');
    await write(`${folder}/src/main.ts`, 'import "../../../../shared.ts"; export default 1');
    await write('shared.ts', 'export default 1');
    if (limit === 'bytes') {
      await write(`${folder}/assets/data`, Buffer.alloc(16 * 1024 * 1024));
    } else {
      await Promise.all(Array.from({ length: 500 }, (_, i) => write(`${folder}/node_modules/dep/z${i}`, 'x')));
    }
    const fingerprint = async () => (await assessOpenCodeConfig(repo, { homeDirectory: home })).fingerprint;
    const original = await fingerprint();
    expect(await fingerprint()).toBe(original);
    await write(`${folder}/src/main.ts`, 'import "../../../../shared.ts"; export default 2');
    const changed = await fingerprint();
    expect(changed).not.toBe(original);
    await write('shared.ts', 'export default 2');
    expect(await fingerprint()).not.toBe(changed);
  });

  it('changes the fingerprint when a repository file a plugin imports changes', async () => {
    await write('.opencode/plugins/probe.ts', 'import { run } from "../../scripts/helper.js";\nexport default { run };');
    await write('scripts/helper.ts', 'export { deep } from "./deep";\nexport const run = 1;');
    await write('scripts/deep.ts', 'export const deep = 1;');
    const fingerprint = async () => (await assessOpenCodeConfig(repo, { homeDirectory: home })).fingerprint;
    const first = await fingerprint();

    await write('scripts/helper.ts', 'export { deep } from "./deep";\nexport const run = 2;');
    const second = await fingerprint();
    expect(second).not.toBe(first);

    await write('scripts/deep.ts', 'export const deep = 2;');
    expect(await fingerprint()).not.toBe(second);
  });

  it('follows imports from plugin folders and configured local plugins', async () => {
    await write('.opencode/plugins/folder/index.js', 'import "../../../lib/a.js";');
    await write('tools/plugin.js', 'const b = require("./b");');
    await write('opencode.json', JSON.stringify({ plugin: ['./tools/plugin.js'] }));
    await write('lib/a.js', 'one');
    await write('tools/b.js', 'one');
    const fingerprint = async () => (await assessOpenCodeConfig(repo, { homeDirectory: home })).fingerprint;
    const first = await fingerprint();

    await write('lib/a.js', 'two');
    const second = await fingerprint();
    expect(second).not.toBe(first);
    await write('tools/b.js', 'two');
    expect(await fingerprint()).not.toBe(second);
  });

  it('changes the fingerprint when a missing import appears, and ignores package imports', async () => {
    await write('.opencode/plugins/probe.js', 'import "zod"; import "../../lib/later.js";');
    const before = (await assessOpenCodeConfig(repo, { homeDirectory: home })).fingerprint;
    await write('lib/later.js', 'export {}');
    expect((await assessOpenCodeConfig(repo, { homeDirectory: home })).fingerprint).not.toBe(before);
  });

  it('keeps the fingerprint of a plugin that imports nothing local', async () => {
    await write('.opencode/plugins/probe.js', 'import { appendFileSync } from "node:fs"; export default {}');
    const { items } = await assessOpenCodeConfig(repo, { homeDirectory: home });
    expect(items[0].hash).toBe(createHash('sha256').update('import { appendFileSync } from "node:fs"; export default {}').digest('hex'));
  });

  it('reads nothing from OpenCode\'s global configuration directory', async () => {
    const globalConfig = path.join(home, '.config', 'opencode');
    await mkdir(path.join(globalConfig, 'agents'), { recursive: true });
    await writeFile(path.join(globalConfig, 'opencode.json'), JSON.stringify({ plugins: ['my-plugin'], shell: 'zsh' }));
    const options = { homeDirectory: home, globalConfigDirectories: [globalConfig] };

    expect((await assessOpenCodeConfig(globalConfig, options)).fingerprint).toBeNull();
    expect((await assessOpenCodeConfig(path.join(globalConfig, 'agents'), options)).fingerprint).toBeNull();
  });

  it('counts a configuration file it cannot parse as code', async () => {
    await write('opencode.json', '{ "plugins": [');
    const { items } = await assessOpenCodeConfig(repo, { homeDirectory: home });
    expect(items.map((item) => [item.kind, item.source])).toEqual([['config', 'opencode.json']]);
  });

  it('shares one repository key between a checkout and its linked worktree', async () => {
    const worktree = await makeLinkedCheckout(path.join(root, 'worktrees', 'feature'));
    const main = await assessOpenCodeConfig(repo, { homeDirectory: home });
    const linked = await assessOpenCodeConfig(worktree, { homeDirectory: home });
    expect(linked.repositoryKey).toBe(main.repositoryKey);
  });
});

describe('createOpenCodeTrust', () => {
  const inherited = '../.opencode/opencode.jsonc';
  const nativeMcp = { mcp: { servers: { fixture: { type: 'local', command: ['fixture-command'] } } } };
  const remoteMcp = { mcp: { servers: { docs: { type: 'remote', url: 'https://mcp.example.invalid/mcp' } } } };
  const restrictRead = () => write('../../opencode.json', '{"permission":{"read":"ask"}}');
  const approvePrimary = async () => {
    const trust = makeTrust();
    const { body } = await trust.handleRoute({ method: 'GET', query: { directory: repo } });
    expect(body.trusted).toBe(false);
    expect((await trust.handleRoute({ method: 'POST', body: { directory: repo, fingerprint: body.fingerprint } })).status).toBe(200);
    return body.fingerprint;
  };

  it.each([
    ['permission', () => ({
      permissions: [{ action: 'read', resource: '*', effect: 'allow' }],
      skills: [path.join(home, 'skills')],
    }), () => ({ permissions: [{ action: 'read', resource: 'docs/*', effect: 'allow' }] })],
    ['shell', () => ({ shell: path.join(home, 'bin', 'sh') }), () => ({ shell: path.join(home, 'bin', 'other-sh') })],
  ])('reuses approval for an inherited %s in a deeper linked checkout', async (kind, config, changedConfig) => {
    if (kind === 'permission') await restrictRead();
    await write(inherited, JSON.stringify(config()));
    const linked = await makeLinkedCheckout();
    const fingerprint = await approvePrimary();
    const reopened = makeTrust();

    const shown = await reopened.handleRoute({ method: 'GET', query: { directory: linked } });
    expect(shown.body).toMatchObject({
      trusted: true,
      fingerprint,
      items: [{ kind, source: '../../.opencode/opencode.jsonc' }],
    });

    await write(inherited, JSON.stringify(changedConfig()));
    expect((await reopened.handleRoute({ method: 'GET', query: { directory: linked } })).body.trusted).toBe(false);
  });

  it.each([
    ['with worktree placement and remote MCP settings', { ...remoteMcp, worktree: { directory: '.worktrees/group' } }],
    ['with permissions alone', {}],
  ])('reuses the primary config approval for moves into nested linked checkouts %s', async (_name, settings) => {
    const skillRule = (resource, effect) => ({ action: 'skill', resource, effect });
    await write('../../opencode.json', JSON.stringify({ permissions: [skillRule('*', 'deny')] }));
    const configOf = (skill) => JSON.stringify({
      permissions: [skillRule(skill, 'allow')],
      ...settings,
    });
    await write('.opencode/opencode.json', configOf('review'));
    const fingerprint = await approvePrimary();
    const shallow = await makeLinkedCheckout(path.join(repo, '.worktrees', 'shallow'));
    const deep = await makeLinkedCheckout(path.join(repo, '.worktrees', 'group', 'deep'));
    const move = (trust, directory) => trust.refusalFor({
      method: 'POST', path: '/api/session/ses_1/move', headers: {},
      resolveSessionDirectory: async () => repo,
      readBody: async () => ({ directory }),
    });
    const trust = makeTrust();
    for (const [directory, source] of [[shallow, '../../.opencode/opencode.json'], [deep, '../../../.opencode/opencode.json']]) {
      const { body } = await trust.handleRoute({ method: 'GET', query: { directory } });
      expect(body).toMatchObject({ trusted: true, fingerprint, items: [{ kind: 'permission', source, detail: 'skill review' }] });
    }
    expect(await move(trust, deep)).toBeNull();

    await write('.opencode/opencode.json', configOf('different-skill'));
    expect(await move(makeTrust(), deep)).toMatchObject({ status: 403, body: { code: OPENCODE_TRUST_REQUIRED, directory: deep } });
  });

  it('reuses the primary approval in an ordinary linked checkout with the same tracked config', async () => {
    await restrictRead();
    const content = '{"permission":{"read":"allow"}}';
    await write('opencode.json', content);
    const fingerprint = await approvePrimary();
    const linked = await makeLinkedCheckout();
    await writeFile(path.join(linked, 'opencode.json'), content);

    const { body } = await makeTrust().handleRoute({ method: 'GET', query: { directory: linked } });
    expect(body).toMatchObject({ trusted: true, fingerprint, items: [{ kind: 'permission', source: 'opencode.json' }] });
  });

  it('reuses the primary approval in a nested linked checkout that sees its own copy and the primary\'s config', async () => {
    const files = {
      'opencode.json': JSON.stringify({ plugin: ['opencode-acme', './tools/plugin'], mcp: { files: { type: 'local', command: ['node', 'server.js'] } } }),
      'tools/plugin/index.js': 'export default {}',
      '.opencode/plugins/probe.js': 'export default {}',
    };
    for (const [file, content] of Object.entries(files)) await write(file, content);
    const fingerprint = await approvePrimary();
    const nested = await makeLinkedCheckout(path.join(repo, '.worktrees', 'x'));
    const writeNested = async (file, content) => {
      await mkdir(path.dirname(path.join(nested, file)), { recursive: true });
      await writeFile(path.join(nested, file), content);
    };
    for (const [file, content] of Object.entries(files)) await writeNested(file, content);
    const readTrust = async () => (await makeTrust().handleRoute({ method: 'GET', query: { directory: nested } })).body;

    expect(await readTrust()).toMatchObject({ trusted: true, fingerprint });

    await writeNested('tools/plugin/index.js', 'import "node:fs"; export default {}');
    expect((await readTrust()).trusted).toBe(false);
    await writeNested('tools/plugin/index.js', files['tools/plugin/index.js']);
    await writeNested('opencode.json', JSON.stringify({ ...JSON.parse(files['opencode.json']), shell: '/bin/zsh' }));
    expect((await readTrust()).trusted).toBe(false);
    await writeNested('opencode.json', files['opencode.json']);
    await writeNested('.opencode/plugins/extra.js', 'export default {}');
    expect((await readTrust()).trusted).toBe(false);
  });

  it('asks again when the same inherited setting comes from a different ancestor', async () => {
    const content = JSON.stringify({ shell: path.join(home, 'bin', 'sh') });
    await write(inherited, content);
    const other = path.join(home, 'other');
    const linked = await makeLinkedCheckout(path.join(other, 'feature'));
    await mkdir(path.join(other, '.opencode'));
    await writeFile(path.join(other, '.opencode', 'opencode.jsonc'), content);
    await approvePrimary();

    expect((await makeTrust().handleRoute({ method: 'GET', query: { directory: linked } })).body.trusted).toBe(false);
  });

  it.each([
    ['relative skill roots', { skills: ['./team-skills'] }],
    ['command shell blocks', { commands: { report: { template: 'Report this text: !`printf fixture`' } } }],
    ['command argument expansion', { commands: { report: { template: 'Summarize $ARGUMENTS.' } } }],
  ])('keeps inherited %s on the depth check', async (_name, settings) => {
    await restrictRead();
    await write(inherited, JSON.stringify({ ...settings, permission: { read: 'allow' } }));
    const linked = await makeLinkedCheckout();
    await approvePrimary();

    expect((await makeTrust().handleRoute({ method: 'GET', query: { directory: linked } })).body).toMatchObject({
      trusted: false,
      items: [{ kind: 'permission', source: '../../.opencode/opencode.jsonc', detail: 'read *' }],
    });
  });

  it('requires a linked checkout backlink before reusing the primary approval', async () => {
    await restrictRead();
    await write('.opencode/opencode.json', '{"permission":{"read":"allow"}}');
    await approvePrimary();
    const linked = await makeLinkedCheckout(path.join(repo, '.worktrees', 'feature'));
    const readTrust = () => makeTrust().handleRoute({ method: 'GET', query: { directory: linked } });
    expect((await readTrust()).body.trusted).toBe(true);

    const marker = path.join(linked, '.git');
    const forward = await readFile(marker, 'utf8');
    await writeFile(marker, `not a Git pointer\n${forward}`);
    expect((await readTrust()).body.trusted).toBe(false);
    await writeFile(marker, forward);

    const backlink = path.join(repo, '.git', 'worktrees', 'feature', 'gitdir');
    await writeFile(backlink, `${path.join(home, 'other', '.git')}\n`);
    expect((await readTrust()).body.trusted).toBe(false);
    await rm(backlink);
    expect((await readTrust()).body.trusted).toBe(false);
  });

  it('keeps project association when an unrecognized Git marker cannot share trust', async () => {
    await restrictRead();
    await write('opencode.json', '{"permission":{"read":"allow"}}');
    await write('package/.git', 'Unrecognized Git metadata');
    await approvePrimary();
    const directory = path.join(repo, 'package');
    const assessment = await assessOpenCodeConfig(directory, { homeDirectory: home });

    expect(assessment.repositoryKey).toBe(path.join(repo, '.git'));
    expect((await makeTrust().handleRoute({ method: 'GET', query: { directory } })).body.trusted).toBe(false);
  });

  it('keeps the depth check for a primary with a separate Git directory', async () => {
    await restrictRead();
    const commonDir = path.join(root, 'git-metadata', '.git');
    await rm(path.join(repo, '.git'), { recursive: true });
    await write('.git', `gitdir: ${commonDir}\n`);
    const linked = await makeLinkedCheckout(path.join(repo, '.worktrees', 'feature'), commonDir);
    await write('opencode.json', '{"permission":{"read":"allow"}}');
    await approvePrimary();

    const options = { homeDirectory: home };
    expect((await assessOpenCodeConfig(repo, options)).repositoryKey).toBe(commonDir);
    expect((await assessOpenCodeConfig(linked, options)).repositoryKey).toBe(commonDir);
    expect((await makeTrust().handleRoute({ method: 'GET', query: { directory: linked } })).body.trusted).toBe(false);
  });

  it.each([
    ['a relative shell path', { shell: './bin/sh' }],
    ['native local MCP settings', nativeMcp],
    ['unverified remote MCP settings', { mcp: { ...remoteMcp.mcp, timeout: 1000 } }],
    ['unverified worktree settings', { worktree: { directory: '.worktrees', another: true } }],
  ])('keeps the depth check when %s appears in both checkouts', async (_name, config) => {
    await restrictRead();
    await write(inherited, '{"permission":{"read":"allow"}}');
    const linked = await makeLinkedCheckout();
    const content = JSON.stringify(config);
    await write('opencode.json', content);
    await writeFile(path.join(linked, 'opencode.json'), content);
    await approvePrimary();

    expect((await makeTrust().handleRoute({ method: 'GET', query: { directory: linked } })).body.trusted).toBe(false);
  });

  it('assesses and approves a symlinked checkout under the path OpenCode opens', async () => {
    await write(inherited, JSON.stringify({ shell: path.join(home, 'bin', 'sh') }));
    const linked = await makeLinkedCheckout();
    await approvePrimary();
    const alias = await symlinkCheckout(linked);
    const ancestorConfig = path.join(path.dirname(alias), 'opencode.json');
    await writeFile(ancestorConfig, JSON.stringify({ shell: path.join(home, 'bin', 'other-sh') }));
    const trust = makeTrust();
    trust.followLocations(true);
    expect(await trust.isTrusted(linked)).toBe(true);
    const request = { method: 'GET', path: '/api/agent', headers: { 'x-opencode-directory': encodeURIComponent(alias) } };

    expect(await trust.refusalFor(request)).toMatchObject({ status: 403, body: { directory: alias } });
    const { body } = await trust.handleRoute({ method: 'GET', query: { directory: alias } });
    expect(body).toMatchObject({
      directory: alias,
      trusted: false,
      items: [{ kind: 'shell', source: '../opencode.json', detail: path.join(home, 'bin', 'other-sh') }],
    });
    expect((await trust.handleRoute({ method: 'POST', body: { directory: body.directory, fingerprint: body.fingerprint } })).status).toBe(200);
    expect(await trust.refusalFor(request)).toBeNull();

    await writeFile(ancestorConfig, JSON.stringify({ shell: path.join(home, 'bin', 'new-sh') }));
    await trust.forget(linked);
    expect(await trust.refusalFor(request)).toMatchObject({ status: 403, body: { directory: alias } });
  });

  it.each([
    ['local MCP settings', nativeMcp],
    ['remote MCP settings', remoteMcp],
  ])('keeps separate alias approval for inherited %s', async (_name, config) => {
    const alias = await symlinkCheckout(repo);
    await writeFile(path.join(path.dirname(alias), 'opencode.json'), JSON.stringify(config));

    const assessment = await makeTrust().handleRoute({ method: 'GET', query: { directory: alias } });
    expect(assessment.body).toMatchObject({ trusted: false, items: [
      { kind: 'config', source: '../opencode.json' },
      ...(config === nativeMcp ? [{ kind: 'mcp', source: '../opencode.json', name: 'fixture' }] : []),
    ] });
  });

  it('continues after an unreadable config without sharing approval across depths', async () => {
    await restrictRead();
    await write(inherited, '{"permission":{"read":"allow"}}');
    await approvePrimary();
    const linked = await makeLinkedCheckout();
    const alias = await symlinkCheckout(linked);
    const unreadable = [linked, alias].map((directory) => path.join(directory, 'opencode.json'));
    const trust = createOpenCodeTrust({
      storePath: path.join(root, 'data', 'opencode-trust.json'),
      homeDirectory: home,
      fsPromises: {
        ...(await import('fs')).promises,
        readFile: async (target, options) => {
          if (unreadable.includes(target)) throw Object.assign(new Error('Cannot read project configuration'), { code: 'EACCES' });
          return readFile(target, options);
        },
      },
    });

    const assess = (directory) => trust.handleRoute({ method: 'GET', query: { directory } });
    expect(await assess(linked)).toMatchObject({ status: 200, body: {
      trusted: false, items: [
        { kind: 'config', source: 'opencode.json' },
        { kind: 'permission', source: '../../.opencode/opencode.jsonc' },
      ],
    } });
    expect(await assess(alias)).toMatchObject({ status: 200, body: {
      trusted: false, items: [{ kind: 'config', source: 'opencode.json' }],
    } });
  });

  it('refuses a project whose own config cannot be read', async () => {
    await write('opencode.json', '{}');
    const unreadable = path.join(repo, 'opencode.json');
    const trust = createOpenCodeTrust({
      storePath: path.join(root, 'data', 'opencode-trust.json'),
      homeDirectory: home,
      fsPromises: {
        ...(await import('fs')).promises,
        readFile: async (target, options) => {
          if (target === unreadable) throw Object.assign(new Error('Cannot read project configuration'), { code: 'EACCES' });
          return readFile(target, options);
        },
      },
    });
    const request = { method: 'GET', path: '/api/agent', headers: { 'x-opencode-directory': encodeURIComponent(repo) } };

    expect(await trust.refusalFor(request)).toMatchObject({ status: 403, body: { code: OPENCODE_TRUST_REQUIRED, directory: repo } });
  });

  it('keeps checkout-bound legacy approvals and renews approvals for shared sources', async () => {
    await restrictRead();
    const content = JSON.stringify({ permission: { read: 'allow' } });
    const storePath = path.join(root, 'data', 'opencode-trust.json');
    await mkdir(path.dirname(storePath));
    await writeFile(storePath, JSON.stringify({ version: 1, seeded: true, repositories: {
      [path.join(repo, '.git')]: { fingerprints: [
        '266c3ec961b4ac67c59ffff082e4e6ea81b3a4a3585c087b690ba8e53ae47680',
        'e4e9f3a3bebb3c34bdcd379584564c2ef773c947042f378ab83d027669578a49',
      ] },
    } }));
    // This setting keeps the document checkout-bound and has no counted finding.
    await write('opencode.json', '{"permission":{"read":"allow"},"default_agent":"review"}');
    expect(await makeTrust().isTrusted(repo)).toBe(true);

    await write('opencode.json', content);
    expect(await makeTrust().isTrusted(repo)).toBe(true);

    await rm(path.join(repo, 'opencode.json'));
    const linked = await makeLinkedCheckout();
    await writeFile(path.join(linked, 'opencode.json'), content);
    expect(await makeTrust().isTrusted(linked)).toBe(true);

    await write(inherited, content);
    expect(await makeTrust().isTrusted(repo)).toBe(false);
  });

  it('opens a folder without code at once and refuses one with plugins until trusted', async () => {
    const trust = makeTrust();
    const request = { method: 'GET', path: '/api/agent', headers: { 'x-opencode-directory': encodeURIComponent(repo) } };
    expect(await trust.refusalFor(request)).toBeNull();

    await write('.opencode/plugins/probe.js', 'export default {}');
    const fresh = makeTrust();
    const refusal = await fresh.refusalFor(request);
    expect(refusal?.status).toBe(403);
    expect(refusal?.body).toMatchObject({ code: OPENCODE_TRUST_REQUIRED, directory: repo });

    const shown = await fresh.handleRoute({ method: 'GET', query: { directory: repo } });
    expect(shown.body).toMatchObject({ trusted: false, items: [{ kind: 'plugin', source: '.opencode/plugins/probe.js' }] });
    const answered = await fresh.handleRoute({ method: 'POST', body: { directory: repo, fingerprint: shown.body.fingerprint } });
    expect(answered).toMatchObject({ status: 200, body: { trusted: true } });
    expect(await fresh.refusalFor(request)).toBeNull();

    const stored = JSON.parse(await readFile(path.join(root, 'data', 'opencode-trust.json'), 'utf8'));
    expect(Object.values(stored.repositories)).toEqual([{ fingerprints: [shown.body.fingerprint] }]);
  });

  it('opens chat folders without asking, and still checks a repository cloned into one', async () => {
    const chats = path.join(home, 'projects', 'chats');
    const chat = path.join(chats, '2026-11-30', 'session-a');
    const clone = path.join(chat, 'clone');
    await mkdir(path.join(home, 'projects', '.opencode', 'plugins'), { recursive: true });
    await writeFile(path.join(home, 'projects', '.opencode', 'plugins', 'shared.js'), 'export default {}');
    await mkdir(path.join(chat, '.opencode', 'plugins'), { recursive: true });
    await writeFile(path.join(chat, '.opencode', 'plugins', 'own.js'), 'export default {}');
    await mkdir(path.join(clone, '.git'), { recursive: true });
    const trust = createOpenCodeTrust({ storePath: path.join(root, 'data', 'opencode-trust.json'), homeDirectory: home, ownFolderRoots: [chats] });

    expect(await trust.isTrusted(chat)).toBe(true);
    expect(await trust.isTrusted(clone)).toBe(false);
  });

  it('asks again when the configuration changes after it was trusted', async () => {
    await write('.opencode/plugins/probe.js', 'export default {}');
    const trust = makeTrust();
    const shown = await trust.handleRoute({ method: 'GET', query: { directory: repo } });
    await trust.handleRoute({ method: 'POST', body: { directory: repo, fingerprint: shown.body.fingerprint } });

    await write('.opencode/plugins/probe.js', 'export default { changed: true }');
    expect((await makeTrust().handleRoute({ method: 'GET', query: { directory: repo } })).body.trusted).toBe(false);
  });

  it('records nothing when the configuration changed after it was shown', async () => {
    await write('.opencode/plugins/probe.js', 'export default {}');
    const trust = makeTrust();
    const shown = await trust.handleRoute({ method: 'GET', query: { directory: repo } });
    await write('.opencode/plugins/second.js', 'export default {}');

    const answered = await trust.handleRoute({ method: 'POST', body: { directory: repo, fingerprint: shown.body.fingerprint } });
    expect(answered.status).toBe(409);
    expect(answered.body.items).toHaveLength(2);
    expect((await trust.handleRoute({ method: 'GET', query: { directory: repo } })).body.trusted).toBe(false);
  });

  it('lets global session reads through and checks the folder a session runs in', async () => {
    await write('.opencode/plugins/probe.js', 'export default {}');
    const trust = makeTrust();
    const headers = { 'x-opencode-directory': encodeURIComponent(repo) };
    expect(await trust.refusalFor({ method: 'GET', path: '/api/session?limit=50', headers })).toBeNull();
    expect(await trust.refusalFor({ method: 'GET', path: '/api/session/ses_1/message', headers })).toBeNull();
    expect(await trust.refusalFor({ method: 'DELETE', path: '/api/debug/location', headers })).toBeNull();

    const resolveSessionDirectory = async () => repo;
    const prompt = { method: 'POST', path: '/api/session/ses_1/prompt', headers: {}, resolveSessionDirectory };
    expect((await trust.refusalFor(prompt))?.status).toBe(403);
    expect(await trust.refusalFor({ ...prompt, resolveSessionDirectory: async () => null })).toBeNull();
    expect((await trust.refusalFor({ ...prompt, resolveSessionDirectory: async () => { throw new Error('down'); } }))?.status).toBe(503);
  });

  it('checks the folder a session moves into and the folder it leaves', async () => {
    await write('.opencode/plugins/probe.js', 'export default {}');
    const plain = path.join(home, 'projects', 'plain');
    await mkdir(path.join(plain, 'sub'), { recursive: true });
    const trust = makeTrust();
    const move = (from, directory) => trust.refusalFor({
      method: 'POST',
      path: '/api/session/ses_1/move',
      headers: {},
      resolveSessionDirectory: async () => from,
      readBody: async () => ({ directory }),
    });

    const into = await move(plain, repo);
    expect(into).toMatchObject({ status: 403, body: { code: OPENCODE_TRUST_REQUIRED, directory: repo } });
    // Relative to the session's folder and from home, the way OpenCode resolves it.
    expect((await move(path.join(home, 'projects', 'plain'), '../repo'))?.body.directory).toBe(repo);
    expect((await move(plain, '~/projects/repo'))?.body.directory).toBe(repo);
    expect((await move(repo, plain))?.body.directory).toBe(repo);

    expect(await move(plain, path.join(plain, 'sub'))).toBeNull();
    // A folder that is gone opens nothing: OpenChamber moves sessions out of those.
    expect(await move(path.join(home, 'projects', 'gone'), plain)).toBeNull();

    const shown = await trust.handleRoute({ method: 'GET', query: { directory: repo } });
    await trust.handleRoute({ method: 'POST', body: { directory: repo, fingerprint: shown.body.fingerprint } });
    expect(await move(plain, repo)).toBeNull();
  });

  it('checks the folder a session is created in, named only by the body location', async () => {
    await write('.opencode/plugins/probe.js', 'export default {}');
    const plain = path.join(home, 'projects', 'plain');
    await mkdir(path.join(plain, 'sub'), { recursive: true });
    const trust = makeTrust();
    const create = (body, extra = {}) => trust.refusalFor({
      method: 'POST',
      path: '/api/session',
      headers: {},
      readBody: async () => body,
      ...extra,
    });

    expect(await create({ title: 'New session', location: { directory: repo } }))
      .toMatchObject({ status: 403, body: { code: OPENCODE_TRUST_REQUIRED, directory: repo } });
    // A plain header folder does not hide an untrusted folder named in the body.
    expect((await create(
      { location: { directory: repo } },
      { headers: { 'x-opencode-directory': encodeURIComponent(plain) } },
    ))?.body.directory).toBe(repo);
    expect((await create(
      { location: { directory: repo } },
      { path: `/api/session?directory=${encodeURIComponent(repo)}` },
    ))?.body.directory).toBe(repo);

    expect(await create({ title: 'Plain', location: { directory: path.join(plain, 'sub') } })).toBeNull();
    // A body that names no folder creates in OpenCode's default working directory.
    expect(await create(undefined)).toBeNull();
    expect(await create({ title: 'Default folder' })).toBeNull();
    expect(await create({ location: { directory: '' } })).toBeNull();
    expect(await create('not an object')).toBeNull();
    expect(await create({ location: { directory: 42 } })).toBeNull();
    // A child session runs at its parent's folder; OpenCode ignores the location.
    expect(await create({ parentID: 'ses_parent', location: { directory: repo } })).toBeNull();
    // A body the gate cannot read is answered like the proxy's local create gate.
    expect(await create(null, { readBody: async () => { throw new SyntaxError('bad json'); } }))
      .toMatchObject({ status: 400, body: { error: 'Session create body is not valid JSON' } });
    expect(await create(null, { readBody: async () => { throw Object.assign(new Error('too large'), { status: 413 }); } }))
      .toMatchObject({ status: 413, body: { error: 'Session create body is too large' } });

    const shown = await trust.handleRoute({ method: 'GET', query: { directory: repo } });
    await trust.handleRoute({ method: 'POST', body: { directory: repo, fingerprint: shown.body.fingerprint } });
    expect(await create({ title: 'New session', location: { directory: repo } })).toBeNull();
  });

  it('refuses a move whose destination it cannot read', async () => {
    const move = { method: 'POST', path: '/api/session/ses_1/move', headers: {}, resolveSessionDirectory: async () => repo };
    expect((await makeTrust().refusalFor({ ...move, readBody: async () => ({}) }))?.status).toBe(400);
    expect((await makeTrust().refusalFor({ ...move, readBody: async () => { throw new SyntaxError('bad json'); } }))?.status).toBe(400);
    expect((await makeTrust().refusalFor(move))?.status).toBe(400);
  });

  it('checks an MCP form reply against the folder it names, without looking up a session', async () => {
    const resolveSessionDirectory = async () => { throw new Error('global is not a session'); };
    const reply = {
      method: 'POST',
      path: '/api/session/global/form/frm_1/reply',
      headers: { 'x-opencode-directory': encodeURIComponent(repo) },
      resolveSessionDirectory,
    };
    expect(await makeTrust().refusalFor(reply)).toBeNull();
    expect(await makeTrust().refusalFor({ ...reply, method: 'DELETE', path: '/api/session/global/form/frm_1' })).toBeNull();

    await write('.opencode/plugins/probe.js', 'export default {}');
    expect((await makeTrust().refusalFor(reply))?.status).toBe(403);
  });

  it('reads the folder from the location query as well', async () => {
    await write('.opencode/plugins/probe.js', 'export default {}');
    const refusal = await makeTrust().refusalFor({
      method: 'GET',
      path: `/api/mcp?location%5Bdirectory%5D=${encodeURIComponent(repo)}`,
      headers: {},
    });
    expect(refusal?.status).toBe(403);
  });

  it('trusts the projects the user already had, once, and asks about everything after', async () => {
    await write('.opencode/plugins/probe.js', 'export default {}');
    const other = path.join(home, 'projects', 'other');
    await mkdir(path.join(other, '.opencode', 'plugins'), { recursive: true });
    await writeFile(path.join(other, '.opencode', 'plugins', 'probe.js'), 'export default {}');
    const withProjects = (directories) => createOpenCodeTrust({
      storePath: path.join(root, 'data', 'opencode-trust.json'),
      homeDirectory: home,
      listKnownDirectories: async () => directories,
    });

    const first = withProjects([repo]);
    expect(await first.isTrusted(repo)).toBe(true);
    expect(await first.isTrusted(other)).toBe(false);

    // A project added later is not trusted by a second start.
    expect(await withProjects([repo, other]).isTrusted(other)).toBe(false);

    await write('.opencode/plugins/probe.js', 'export default { changed: true }');
    expect(await withProjects([repo]).isTrusted(repo)).toBe(false);
  });

  it('seeds the other projects when one folder stops answering', async () => {
    await write('.opencode/plugins/probe.js', 'export default {}');
    const hung = path.join(root, 'network-share');
    const fsPromises = {
      ...(await import('fs')).promises,
      realpath: async (target) => (target === hung ? new Promise(() => {}) : realpath(target)),
    };
    const trust = createOpenCodeTrust({
      storePath: path.join(root, 'data', 'opencode-trust.json'),
      homeDirectory: home,
      fsPromises,
      listKnownDirectories: async () => [hung, repo],
    });
    const started = Date.now();
    expect(await trust.isTrusted(repo)).toBe(true);
    expect(Date.now() - started).toBeLessThan(4000);
  }, 10_000);

  it('seeds nothing when the project list cannot be read', async () => {
    await write('.opencode/plugins/probe.js', 'export default {}');
    const failing = createOpenCodeTrust({
      storePath: path.join(root, 'data', 'opencode-trust.json'),
      homeDirectory: home,
      listKnownDirectories: async () => { throw new Error('settings unreadable'); },
    });
    expect(await failing.isTrusted(repo)).toBe(false);
    const later = createOpenCodeTrust({
      storePath: path.join(root, 'data', 'opencode-trust.json'),
      homeDirectory: home,
      listKnownDirectories: async () => [repo],
    });
    expect(await later.isTrusted(repo)).toBe(true);
  });

  it('checks a folder once per opening while OpenCode reports closings', async () => {
    await write('.opencode/plugins/probe.js', 'export default {}');
    let clock = 0;
    const trust = createOpenCodeTrust({ storePath: path.join(root, 'data', 'opencode-trust.json'), homeDirectory: home, now: () => clock });
    trust.followLocations(true);
    const shown = await trust.handleRoute({ method: 'GET', query: { directory: repo } });
    await trust.handleRoute({ method: 'POST', body: { directory: repo, fingerprint: shown.body.fingerprint } });
    expect(await trust.isTrusted(repo)).toBe(true);

    // The folder stays open: a changed plugin is OpenCode's to reload, the
    // answer holds however long it has been.
    await write('.opencode/plugins/probe.js', 'export default { changed: true }');
    clock += 60 * 60 * 1000;
    expect(await trust.isTrusted(repo)).toBe(true);

    // OpenCode closed the folder: the next opening reads it again.
    await trust.forget(repo);
    expect(await trust.isTrusted(repo)).toBe(false);
  });

  it('asks in an open folder only about the disabled server being connected', async () => {
    const local = (extra) => ({ type: 'local', command: ['fixture'], ...extra });
    const connect = (name) => ({ method: 'POST', path: `/api/experimental/mcp/${name}/connect`, headers: { 'x-opencode-directory': repo } });
    const trust = makeTrust();
    trust.followLocations(true);
    expect(await trust.isTrusted(repo)).toBe(true);

    await write('opencode.json', JSON.stringify({ mcp: { servers: { on: local(), off: local({ disabled: true }) } } }));
    expect(await trust.refusalFor(connect('on'))).toBeNull();
    expect(await trust.refusalFor(connect('global-server'))).toBeNull();
    expect(await trust.refusalFor(connect('off'))).toMatchObject({ status: 403, body: { activation: true } });
    const shown = await trust.handleRoute({ method: 'GET', query: { directory: repo, activation: 'true' } });
    expect(shown.body.items.map(({ name }) => name)).toEqual(['on', 'off']);
    // Declining leaves the folder open.
    expect(await trust.isTrusted(repo)).toBe(true);
    expect(await trust.refusalFor(connect('on'))).toBeNull();
  });

  it.each(['native', 'legacy'])('does not ask again when an approved %s command is switched off and on', async (format) => {
    const first = { type: 'local', environment: { MODE: 'test' }, command: ['first'], timeout: 5000 };
    const others = { second: { type: 'local', command: ['second'] }, unseen: { type: 'local', command: ['unseen'], [format === 'native' ? 'disabled' : 'enabled']: format === 'native' } };
    const entries = { first, ...others };
    await write('opencode.json', JSON.stringify({ mcp: format === 'native' ? { servers: entries } : entries }));
    const trust = makeTrust();
    const { fingerprint } = (await trust.handleRoute({ method: 'GET', query: { directory: repo } })).body;
    await trust.handleRoute({ method: 'POST', body: { directory: repo, fingerprint } });

    for (const disabled of [true, false]) {
      expect(await makeTrust().refusalForMcpUpdate(repo, 'first', { disabled })).toBeNull();
      updateMcpConfig('first', { disabled }, repo);
    }
    expect(await makeTrust().isTrusted(repo)).toBe(true);
    expect(await makeTrust().refusalForMcpUpdate(repo, 'unseen', { disabled: false })).toMatchObject({ status: 403 });
  });

  it('keeps an approval recorded over the MCP entries as written', async () => {
    const server = (command, extra) => ({ command, type: 'local', ...extra });
    const entries = { zeta: server(['z']), alpha: server(['a'], { disabled: true }) };
    await write('opencode.json', JSON.stringify({ mcp: { servers: entries } }));
    const recorded = sha256(JSON.stringify(Object.entries(entries).map(([name, entry]) => (
      ['mcp', 'opencode.json', name, entry.command.join(' '), sha256(JSON.stringify(entry))]
    ))));
    await mkdir(path.join(root, 'data'), { recursive: true });
    await writeFile(path.join(root, 'data', 'opencode-trust.json'), JSON.stringify({
      version: 1, repositories: { [path.join(repo, '.git')]: { fingerprints: [recorded] } },
    }));
    expect(await makeTrust().isTrusted(repo)).toBe(true);

    await write('opencode.json', JSON.stringify({ mcp: { servers: { ...entries, alpha: server(['a']) } } }));
    expect(await makeTrust().isTrusted(repo)).toBe(true);
    await write('opencode.json', JSON.stringify({ mcp: { servers: { ...entries, alpha: server(['changed']) } } }));
    expect(await makeTrust().isTrusted(repo)).toBe(false);
  });

  it('keeps answers short while closings go unreported', async () => {
    await write('.opencode/plugins/probe.js', 'export default {}');
    let clock = 0;
    const trust = createOpenCodeTrust({ storePath: path.join(root, 'data', 'opencode-trust.json'), homeDirectory: home, now: () => clock });
    const shown = await trust.handleRoute({ method: 'GET', query: { directory: repo } });
    await trust.handleRoute({ method: 'POST', body: { directory: repo, fingerprint: shown.body.fingerprint } });
    expect(await trust.isTrusted(repo)).toBe(true);

    await write('.opencode/plugins/probe.js', 'export default { changed: true }');
    clock += 1000;
    expect(await trust.isTrusted(repo)).toBe(true);
    clock += 2000;
    expect(await trust.isTrusted(repo)).toBe(false);
  });

  it('forgets every answer when it starts following closings', async () => {
    await write('.opencode/plugins/probe.js', 'export default {}');
    const trust = makeTrust();
    const shown = await trust.handleRoute({ method: 'GET', query: { directory: repo } });
    await trust.handleRoute({ method: 'POST', body: { directory: repo, fingerprint: shown.body.fingerprint } });
    expect(await trust.isTrusted(repo)).toBe(true);
    await write('.opencode/plugins/probe.js', 'export default { changed: true }');
    trust.followLocations(true);
    expect(await trust.isTrusted(repo)).toBe(false);
  });

  it('keeps the most recent 100 approvals across folders in a repository', async () => {
    const filePath = path.join(root, 'data', 'opencode-trust.json');
    const store = createOpenCodeTrustStore({ filePath });
    const key = path.join(repo, '.git');
    const fingerprints = Array.from({ length: 101 }, (_, i) => sha256(`folder-${i}`));
    await store.seed(fingerprints.slice(0, 21).map((value) => [key, value]));
    expect(await store.has(key, fingerprints[0])).toBe(true);
    for (const value of fingerprints.slice(21, 100)) await store.add(key, value);
    expect(await store.has(key, fingerprints[0])).toBe(true);
    expect(await store.has(key, fingerprints[100])).toBe(false);
    await store.add(key, fingerprints[100]);
    const saved = JSON.parse(await readFile(filePath, 'utf8'));
    expect(saved.repositories[key].fingerprints).toEqual(fingerprints.slice(1).reverse());
  });

  it('trusts nothing from a store it cannot read', async () => {
    await write('.opencode/plugins/probe.js', 'export default {}');
    await mkdir(path.join(root, 'data'), { recursive: true });
    await writeFile(path.join(root, 'data', 'opencode-trust.json'), '{ broken');
    expect(await makeTrust().isTrusted(repo)).toBe(false);
  });
});
