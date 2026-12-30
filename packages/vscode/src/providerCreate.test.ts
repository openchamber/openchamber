import './opencodeConfigTestHome';
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { configureOpenCodeCredentials } from './opencodeAuth';
import { OPENCODE_CONFIG_DIR } from './opencodeConfigPaths';
import { createProvider } from './providerCreate';

const config = {
  name: 'Company', npm: '@ai-sdk/openai-compatible',
  settings: { baseURL: 'https://llm.example.com/v1' }, models: { m: { name: 'M' } },
};
const globalFile = path.join(OPENCODE_CONFIG_DIR, 'opencode.json');
let project: string;
const storeKeyFor = (integrationID: string) => configureOpenCodeCredentials({
  list: async () => [{ id: 'cred_1', integrationID, label: 'key', active: true, value: { type: 'key', key: 'sk-test' } }],
});
const save = (scope: 'user' | 'project', workingDirectory = project) =>
  createProvider({ providerId: 'company', config, workingDirectory, scope, hasCredential: true });

beforeEach(() => { project = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-create-')); });
afterEach(() => {
  configureOpenCodeCredentials(null);
  fs.rmSync(project, { recursive: true, force: true });
  fs.rmSync(globalFile, { force: true });
});

test('a second project cannot take over the key saved for the same provider ID', async () => {
  storeKeyFor('unrelated');
  assert.equal((await save('project')).ok, true);
  storeKeyFor('company');
  assert.equal((await save('project')).ok, true);

  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-create-'));
  try {
    const scopes: ('project' | 'user')[] = ['project', 'user'];
    for (const scope of scopes) {
      const refused = await save(scope, other);
      assert.equal(refused.ok ? null : refused.refusal.code, 'provider_key_shared');
    }
    assert.deepEqual(fs.readdirSync(other), []);
    assert.equal(fs.existsSync(globalFile), false);
  } finally {
    fs.rmSync(other, { recursive: true, force: true });
  }
});

test('a project cannot add a provider that is disabled everywhere', async () => {
  storeKeyFor('unrelated');
  fs.mkdirSync(OPENCODE_CONFIG_DIR, { recursive: true });
  fs.writeFileSync(globalFile, JSON.stringify({ disabled_providers: ['company'] }));
  const refused = await save('project');
  assert.equal(refused.ok ? null : refused.refusal.code, 'provider_disabled');
  assert.deepEqual(fs.readdirSync(project), []);
});
