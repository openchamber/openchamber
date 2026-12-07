import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

import { nodeCompression } from '../../compression.js';
import { createObjectCodec } from '../../object-codec.js';
import { createTestKeys, type SharedKeyring } from '../test-keys.js';
import { check, eventually, startStand, type StandInstance } from '../stand.js';

const providerKey = 'fixture-provider-credential';
const launchKey = 'fixture-launch-environment-only';
const inlineKey = 'fixture-inline-config-credential';
const oauthToken = 'fixture-github-oauth-token';
const passphrase = 'fixture-ssh-passphrase';
const inventoryRoute = '/api/git/managed-ssh-credentials';
const providerId = 'stand-provider';
const modelRoute = `/api/provider/${providerId}/source`;

const providerConfigured = async (instance: StandInstance) => (await instance.api<{
  sources: { auth: { exists: boolean } };
}>(modelRoute)).sources.auth.exists;

const configFile = (instance: StandInstance) => path.join(instance.openCodeConfigDir, 'opencode.json');

const makeSshKey = async (instance: StandInstance, phrase = passphrase) => {
  const root = path.join(instance.home, '.ssh');
  await fs.mkdir(root, { mode: 0o700 });
  const file = path.join(root, 'id_ed25519');
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', phrase, '-f', file], { stdio: 'ignore' });
  const result = await instance.api<{ candidates: { candidateId: string; fingerprint: string }[] }>(inventoryRoute, { body: { operation: 'discover', passphrase: phrase } });
  const entry = result.candidates.find(({ candidateId }) => candidateId);
  if (!entry) throw new Error('Stand could not discover the test SSH key');
  return instance.api<{ status: string }>(inventoryRoute, {
    body: { operation: 'import', candidateId: entry.candidateId, expectedFingerprint: entry.fingerprint, confirmed: true, passphrase: phrase },
  });
};

const run = async () => {
  const stand = await startStand({ startOpenCode: true, deviceEnv: { a: { OPENAI_API_KEY: launchKey } } });
  try {
    const [a, b] = stand.instances;
    if (!a || !b) throw new Error('Stand requires two instances');
    await eventually(async () => (await a.api(modelRoute)).providerId === providerId, 'OpenCode is ready on a');
    await eventually(async () => (await b.api(modelRoute)).providerId === providerId, 'OpenCode is ready on b');

    await a.api('/api/provider', { method: 'PUT', body: { providerID: providerId, hasCredential: true, scope: 'user', config: {
      name: 'Stand Provider', package: 'aisdk:@ai-sdk/openai-compatible', settings: { baseURL: 'http://localhost:1/v1' }, models: { sample: { name: 'Sample' } },
    } } });
    const directory = { 'location[directory]': a.home };
    await eventually(async () => Boolean(await a.api(`/api/integration/${providerId}`, { query: directory })), 'the custom provider is registered on a');
    await a.api(`/api/integration/${providerId}/connect/key`, { query: directory, body: { key: providerKey } });
    await a.api('/api/environment', { method: 'PUT', body: { secrets: { FIXTURE_SECRET: 'fixture-saved-environment' } } });
    await a.api('/api/git/identities', { body: { id: 'fixture-identity', name: 'Work', userName: 'Sample User', userEmail: 'sample@example.invalid' } });
    await a.syncNow();
    await b.syncNow();
    check(await providerConfigured(b), 'b has the provider API key configured');
    const launchProvider = await b.api<{ sources: { auth: { exists: boolean } } }>('/api/provider/openai/source');
    check(!launchProvider.sources.auth.exists, 'b has no stored OpenAI key from the launch environment on a');
    const environment = await b.api<{ secrets: string[] }>('/api/environment');
    check(environment.secrets.includes('FIXTURE_SECRET'), 'b lists the saved environment secret');
    check((await b.api<{ id: string }[]>('/api/git/identities')).some(({ id }) => id === 'fixture-identity'), 'b has the original Git identity ID');
    await b.api('/api/environment', { method: 'PUT', body: { secrets: { FIXTURE_SECRET: null, REPLACEMENT_SECRET: 'fixture-edited-environment' } } });
    await b.syncNow('secrets');
    await a.syncNow('secrets');
    const edited = await a.api<{ secrets: string[] }>('/api/environment');
    check(edited.secrets.includes('REPLACEMENT_SECRET') && !edited.secrets.includes('FIXTURE_SECRET'), 'environment creation and deletion sync from b back to a');

    await fs.writeFile(path.join(a.dataDir, 'github-auth.json'), JSON.stringify({
      accessToken: oauthToken, user: { id: 501, login: 'sample-oauth-user' }, source: 'oauth',
    }), { mode: 0o600 });
    const missingLogin = () => b.api<{ logins: { provider: string; label: string; devices: string[] }[] }>('/api/openchamber-account/sign-ins');
    await eventually(async () => (await missingLogin()).logins.some(({ provider, label, devices }) =>
      provider === 'github' && label === 'sample-oauth-user' && devices.includes(a.deviceId)), 'b finds the GitHub OAuth sign-in after the auth file changes');
    check(!JSON.stringify(await missingLogin()).includes(oauthToken), 'sign-in suggestions contain no OAuth token');
    const github = await a.api<{ accounts: { id: string; accountId?: string }[] }>('/api/source-control/github/auth/accounts');
    const login = github.accounts[0];
    if (!login) throw new Error('No GitHub fixture account');
    await a.api('/api/source-control/github/auth', { method: 'DELETE', query: { accountId: login.accountId ?? login.id } });
    await a.syncNow('sign-ins');
    await b.syncNow('sign-ins');
    check((await missingLogin()).logins.length === 0, 'signing out on a removes its sign-in suggestion on b');

    await a.api('/api/config/mcp/stand-mcp', { body: { type: 'remote', url: 'http://localhost:1/mcp', disabled: true,
      headers: { Authorization: 'fixture-mcp-header' }, oauth: { clientId: 'fixture-client' } } });
    await fs.writeFile(path.join(a.dataDir, 'mcp-oauth-assignments.json'), JSON.stringify({ fixture: { token: oauthToken } }), { mode: 0o600 });
    await a.syncNow();
    await b.syncNow();
    check((await b.api('/api/config/mcp/stand-mcp')).name === 'stand-mcp', 'b sees the MCP server through the config route');
    check(!await fs.stat(path.join(b.dataDir, 'mcp-oauth-assignments.json')).then(() => true, () => false), 'MCP OAuth assignments stay on a');
    await b.api('/api/config/mcp/stand-mcp', { method: 'PATCH', body: { timeout: 5000 } });
    await b.syncNow('mcp');
    await a.syncNow('mcp');
    check((await a.api<{ timeout: { execution: number } }>('/api/config/mcp/stand-mcp')).timeout.execution === 5000,
      'the MCP edit syncs from b back to a');
    await a.api('/api/config/mcp/stand-mcp', { method: 'DELETE' });
    await a.syncNow('secrets');
    await b.syncNow('secrets');
    await a.syncNow('mcp');
    await b.syncNow('mcp');
    check(!(await b.api<{ name: string }[]>('/api/config/mcp')).some(({ name }) => name === 'stand-mcp'), 'the MCP deletion reaches b');

    const document = JSON.parse(await fs.readFile(configFile(a), 'utf8'));
    await fs.writeFile(configFile(a), JSON.stringify({ ...document, providers: { ...document.providers, anthropic: { settings: { apiKey: inlineKey } } } }));
    await eventually(async () => (await fs.readFile(configFile(b), 'utf8')).includes(inlineKey), 'an editor change reaches b with its inline API key restored');
    const devConfig = JSON.parse(await fs.readFile(path.join(path.dirname(a.home), 'sync-config.json'), 'utf8'));
    const codec = createObjectCodec(createTestKeys(a.deviceId, devConfig.keyring satisfies SharedKeyring), nodeCompression);
    const configOid = await codec.oidFor('opencode-config', 'opencode.json');
    const envelope = stand.server.rows('opencode-config').find(({ oid }) => oid === configOid)?.body;
    if (!envelope) throw new Error('Missing encrypted configuration');
    const opened = await codec.open('opencode-config', configOid, envelope);
    const cloudConfig = Buffer.from(opened.item?.body ?? []).toString('utf8');
    check(cloudConfig.includes('"$secret"') && !cloudConfig.includes(inlineKey), 'the decrypted config item contains only a secret reference');
    const envOid = await codec.oidFor('secrets', 'provider/openai');
    check(!stand.server.rows('secrets').some(({ oid }) => oid === envOid), 'no account object was written for the launch environment key');
    const providerOid = await codec.oidFor('secrets', `provider/${providerId}`);
    const providerBytes = stand.server.rows('secrets').find(({ oid }) => oid === providerOid)?.body;
    check(Boolean(providerBytes && Buffer.from((await codec.open('secrets', providerOid, providerBytes)).item?.body ?? []).includes(providerKey)),
      'the encrypted provider object holds the saved credential');

    check((await makeSshKey(a)).status === 'imported', 'the managed SSH route imports the test key on a');
    await a.syncNow('ssh-keys');
    check(stand.server.rows('ssh-keys').length === 0, 'SSH keys are off by default');
    for (const instance of [a, b]) await instance.api('/api/openchamber-account/sync/kinds', { method: 'PUT', body: { 'ssh-keys': true } });
    await a.syncNow('ssh-keys');
    await b.syncNow('ssh-keys');
    const inventory = await b.api<{ credentials: { capability: { status: string } }[] }>(inventoryRoute, { body: { operation: 'inventory' } });
    check(inventory.credentials.length === 1 && inventory.credentials[0]?.capability.status === 'ready', 'b can verify the synced SSH key with its saved passphrase');
    await fs.writeFile(path.join(a.dataDir, 'git-ssh-credentials.json'), JSON.stringify({ version: 1, keys: [] }), { mode: 0o600 });
    await eventually(async () => (await b.api<{ credentials: unknown[] }>(inventoryRoute, { body: { operation: 'inventory' } })).credentials.length === 0,
      'an editor removal of the SSH registration reaches b');
    check(stand.server.storedBytes().every((bytes) => [providerKey, launchKey, inlineKey, oauthToken, passphrase, 'fixture-mcp-header']
      .every((marker) => !Buffer.from(bytes).includes(marker))), 'the account server stores no plaintext credential markers');
  } finally {
    await stand.stop();
  }
};

const runPolicy = async () => {
  const stand = await startStand({ extraEnv: { OPENCHAMBER_ENTERPRISE_MODE: '1', OPENCHAMBER_ALLOW_ACCOUNT_SYNC: '1' } });
  try {
    const [a, b] = stand.instances;
    if (!a || !b) throw new Error('Stand requires two instances');
    await a.api('/api/openchamber-account/sync/kinds', { method: 'PUT', body: { 'ssh-keys': true } });
    await a.api('/api/environment', { method: 'PUT', body: { secrets: { BLOCKED_FIXTURE: 'fixture-policy-secret' } } });
    if ((await makeSshKey(a, '')).status !== 'imported') throw new Error('Stand could not seed the key blocked by policy');
    await fs.writeFile(configFile(a), JSON.stringify({ model: 'fixture/account-sync' }));
    await a.syncNow();
    await b.syncNow();
    const { status } = await a.api<{ status: { namespaces: Record<string, { state: string }> } }>('/api/openchamber-account/sync/status');
    check(status.namespaces.secrets?.state === 'blocked-by-policy' && status.namespaces['ssh-keys']?.state === 'blocked-by-policy'
      && stand.server.rows('secrets').length === 0 && stand.server.rows('ssh-keys').length === 0, 'enterprise policy blocks secrets and SSH keys');
    check((await fs.readFile(configFile(b), 'utf8')).includes('fixture/account-sync'), 'enterprise policy allows OpenCode config sync');
  } finally {
    await stand.stop();
  }
};

await run();
await runPolicy();
