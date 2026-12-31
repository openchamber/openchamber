import assert from 'node:assert/strict';
import * as fsPromises from 'node:fs/promises';
import * as path from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const api = await import(pathToFileURL(path.resolve(root, 'lib/environment/agent-shell.js')));
  const instanceDir = await fsPromises.mkdtemp(path.join(tmpdir(), 'shell-'));
  try {
    const dir = await api.materializeAgentShellPlugin({ fsPromises, path, instanceDir });
    const files = [];
    for (const name of ['package.json', 'index.js']) {
      const file = path.join(dir, name);
      assert.equal((await fsPromises.stat(file)).mode & 0o777, 0o600);
      files.push(await fsPromises.readFile(file, 'utf8'));
    }
    const plugin = (await import(pathToFileURL(path.join(dir, 'index.js')))).default;
    let hook;
    await plugin.setup({ shell: { hook(name, callback) { assert.equal(name, 'create.before'); hook = callback; } } });
    assert.equal(typeof hook, 'function');
    const dirs = [];
    const runtime = { async forAgentShell(cwd) {
      dirs.push(cwd);
      return { PATH: '/new:/bin', A: 'same', B: 'new' };
    } };
    const request = { directory: 'project', base: '/work', env: { Path: '/bin:/old', A: 'same' } };
    const changes = await api.agentShellChanges(runtime, request);
    assert.deepEqual(changes, { Path: '/new:/bin:/old', B: 'new' });
    assert.deepEqual(await api.agentShellChanges(runtime, { ...request, env: {} }), {});
    assert.deepEqual(await api.agentShellChanges(runtime, { ...request, base: '.' }), {});
    assert.deepEqual(dirs, ['/work/project']);
    return [files, changes, api.AGENT_SHELL_PLUGIN_HELPERS, api.createAgentShellSetupCode({ callbackExpr: 'custom()' })];
  } finally { await fsPromises.rm(instanceDir, { recursive: true, force: true }); }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Shell plugin bytes, hook registration, relative cwd, remote exclusion and PATH overlay match');
