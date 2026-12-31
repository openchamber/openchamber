import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { createNotificationTemplateRuntime } = await import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/notifications/template-runtime.js'))
  : '@openchamber/web/server/lib/notifications/template-runtime.js');
const directory = await mkdtemp(path.join(tmpdir(), 'notify-project-'));
try {
  execFileSync('git', ['init', '-q', '-b', 'template-check'], { cwd: directory });
  execFileSync('git', ['-c', 'user.name=Check', '-c', 'user.email=check@example.test', 'commit', '-qm', 'init', '--allow-empty'], { cwd: directory });
  const calls = [];
  const source = {
    buildOpenCodeUrl: route => `http://localhost${route}`,
    getOpenCodeAuthHeaders: () => ({}),
    async fetchImpl(url) {
      calls.push(url);
      return Response.json({ data: url.includes('/message') ? [
        { type: 'assistant', finish: 'stop', content: [{ type: 'text', text: 'latest' }] },
        { type: 'assistant', id: 'm', content: [{ type: 'text', content: ' earlier ' }, { type: 'tool', text: 'hidden' }] },
      ] : { title: 'Source', location: { directory } } });
    },
  };
  const api = createNotificationTemplateRuntime({
    ...source, readSettingsFromDisk: async () => ({ projects: [{ path: directory, label: ' Local ' }] }),
    resolveGitBinaryForSpawn: () => 'git',
  });
  const event = { properties: { info: { mode: 'deep_agent', modelID: 'model-3-7' } } };
  const variables = await api.buildTemplateVariables(event, 's/a', source);
  assert.equal(variables.branch, 'template-check');
  assert.equal(variables.project_name, 'Local');
  assert.equal(variables.model_name, 'Model 3 7');
  assert.equal(variables.agent_name, 'Deep Agent');
  await api.buildTemplateVariables(event, 's/a', source);
  assert.equal(calls.length, 1);
  const space = { ...source, isSpace: true, machineNameOf: async () => 'Remote', projectNameOf: async () => 'Space' };
  const remote = await api.buildTemplateVariables(event, 's/a', space);
  assert.equal(remote.project_name, 'Space');
  assert.equal(remote.worktree, '');
  assert.equal(calls.length, 2);
  assert.equal(await api.fetchLastAssistantMessageText('s/a', 'm', 4, space), 'earl');
  assert.equal(await api.fetchLastAssistantMessageText('s/a', 'missing', 0, space), 'latest');
  assert.equal(api.shouldApplyResolvedTemplateMessage('X {last_message}', 'X ', remote), false);
  const title = api.resolveNotificationTemplate('{session_name}: {project_name} {unknown}', remote);
  assert.equal(title, 'Source: Space ');
  assert.equal(api.extractLastMessageText({ properties: { info: { content: [{ type: 'text', content: 'skip' }] } } }), '');
  console.log(JSON.stringify({ calls, remote, title }));
} finally {
  await rm(directory, { recursive: true, force: true });
}
