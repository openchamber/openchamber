import fs from 'node:fs/promises';
import { EventEmitter, once } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createEnvironmentStore } from '../environment/store.js';
import { createSavedSecrets, createSecretFiles, createSecretRequests, SECRET_FILE_LIFETIME_MS } from './secret-request.js';

const temporaryDirectories = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

const createHarness = async ({ enabled = true, now } = {}) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-secrets-'));
  temporaryDirectories.push(root);
  const directory = path.join(root, 'secrets');
  // An absent `now` takes the module's default clock.
  const files = createSecretFiles({ directory, now });
  const events = new EventEmitter();
  const onWaitChange = vi.fn((change) => events.emit(change.type));
  const requests = createSecretRequests({ isEnabled: async () => enabled, files, onWaitChange });
  return { directory, files, requests, onWaitChange, waitForCard: () => once(events, 'waiting') };
};

const ask = { label: 'Cloudflare API token', reason: 'To deploy the worker with wrangler.' };
const call = { sessionId: 'ses_1', callId: 'call_1', directory: '/repo' };

describe('secret.request', () => {
  it('writes the saved value to a private file and gives the call only its path', async () => {
    const { directory, requests, onWaitChange, waitForCard } = await createHarness();
    const pending = requests.request(ask, call);
    await waitForCard();
    expect(onWaitChange).toHaveBeenCalledWith({ type: 'waiting', sessionId: 'ses_1', callId: 'call_1', title: 'Cloudflare API token', directory: '/repo' });

    await expect(requests.answer({ sessionId: 'ses_1', callId: 'call_1', value: 'cf-token-123' })).resolves.toEqual({ status: 'saved' });
    const result = await pending;

    expect(result.answer).toEqual({ status: 'saved', file: expect.stringContaining(directory) });
    expect(JSON.stringify(result)).not.toContain('cf-token-123');
    expect(await fs.readFile(result.answer.file, 'utf8')).toBe('cf-token-123');
    if (process.platform !== 'win32') {
      expect((await fs.stat(result.answer.file)).mode & 0o777).toBe(0o600);
      expect((await fs.stat(directory)).mode & 0o777).toBe(0o700);
    }
    expect(onWaitChange).toHaveBeenLastCalledWith({ type: 'settled', sessionId: 'ses_1', callId: 'call_1' });
  });

  it('writes nothing when the user declines', async () => {
    const { directory, requests, waitForCard } = await createHarness();
    const pending = requests.request(ask, call);
    await waitForCard();

    await expect(requests.answer({ sessionId: 'ses_1', callId: 'call_1', declined: true })).resolves.toEqual({ status: 'declined' });

    await expect(pending).resolves.toMatchObject({ answer: { status: 'declined' } });
    expect(await fs.readdir(directory).catch(() => [])).toEqual([]);
  });

  it('refuses an answer for a call that stopped waiting and leaves no file behind', async () => {
    const { directory, requests, waitForCard } = await createHarness();
    const controller = new AbortController();
    const pending = requests.request(ask, { ...call, signal: controller.signal });
    await waitForCard();
    controller.abort();
    await expect(pending).rejects.toBeTruthy();

    await expect(requests.answer({ sessionId: 'ses_1', callId: 'call_1', value: 'late' }))
      .rejects.toMatchObject({ statusCode: 404, message: 'This request is no longer waiting for a secret' });
    expect(await fs.readdir(directory)).toEqual([]);
  });

  it('keeps waiting after an empty value', async () => {
    const { requests, waitForCard } = await createHarness();
    const pending = requests.request(ask, call);
    await waitForCard();

    await expect(requests.answer({ sessionId: 'ses_1', callId: 'call_1', value: '   ' })).rejects.toMatchObject({ statusCode: 400 });
    await requests.answer({ sessionId: 'ses_1', callId: 'call_1', value: 'v' });
    await expect(pending).resolves.toMatchObject({ answer: { status: 'saved' } });
  });

  it.each([
    [{ reason: 'why' }, 400],
    [{ label: 'Key' }, 400],
    [{ label: 'k'.repeat(121), reason: 'why' }, 400],
  ])('refuses the request %o before waiting', async (input, statusCode) => {
    const { requests, onWaitChange } = await createHarness();
    await expect(requests.request(input, call)).rejects.toMatchObject({ statusCode });
    expect(onWaitChange).not.toHaveBeenCalled();
  });

  it('does not wait when the user wrote in the chat before the card appeared', async () => {
    const { directory, onWaitChange } = await createHarness();
    const requests = createSecretRequests({ isEnabled: async () => true, files: createSecretFiles({ directory }), onWaitChange, hasUnreadChat: async () => true });

    await expect(requests.request(ask, call)).resolves.toMatchObject({ answer: { answered: false, reason: 'chat-sent-earlier' } });
    expect(onWaitChange).not.toHaveBeenCalled();
  });

  it('refuses while the tool is turned off', async () => {
    const { requests } = await createHarness({ enabled: false });
    await expect(requests.request(ask, call)).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe('secret.list', () => {
  const createListing = async ({ enabled = true, space = false } = {}) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-secret-list-'));
    temporaryDirectories.push(root);
    const store = createEnvironmentStore({ filePath: path.join(root, 'environment.json') });
    const projects = { '/repo': 'path_repo', '/other': 'path_other' };
    const saved = space ? null : createSavedSecrets({ store, projectIdFor: async (directory) => projects[directory] ?? null });
    const requests = createSecretRequests({ isEnabled: async () => enabled, files: createSecretFiles({ directory: path.join(root, 'secrets') }), saved });
    return { store, requests };
  };

  it('names the secrets saved for the calling session\'s project and for all projects, never a value', async () => {
    const { store, requests } = await createListing();
    await store.updateUser({ secrets: { NPM_TOKEN: 'fake-global-value', AWS_KEY: 'fake-global-value-2' } });
    await store.updateProject('path_repo', { secrets: { DEPLOY_TOKEN: 'fake-project-value' } });
    await store.updateProject('path_other', { secrets: { OTHER_TOKEN: 'fake-other-value' } });

    const listed = await requests.execute('secret.list', {}, { sessionId: 'ses_1', callId: 'call_1', directory: '/repo' });

    expect(listed).toMatchObject({ project: ['DEPLOY_TOKEN'], global: ['AWS_KEY', 'NPM_TOKEN'] });
    expect(listed.note).toContain('exact name');
    expect(JSON.stringify(listed)).not.toContain('fake-');
    // A session outside every project sees only the ones saved for all projects.
    await expect(requests.execute('secret.list', {}, { directory: '/elsewhere' })).resolves.toMatchObject({ project: [], global: ['AWS_KEY', 'NPM_TOKEN'] });
  });

  it('leaves out a name saved before the card had limits, which secret.run would refuse as an env', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-secret-list-legacy-'));
    temporaryDirectories.push(root);
    const longName = `A${'B'.repeat(64)}`;
    const filePath = path.join(root, 'environment.json');
    await fs.writeFile(filePath, JSON.stringify({ version: 1, user: { secrets: { [longName]: 'fake-legacy-value', NPM_TOKEN: 'fake-value' } } }), { mode: 0o600 });
    const store = createEnvironmentStore({ filePath });
    const saved = createSavedSecrets({ store, projectIdFor: async () => null });
    const requests = createSecretRequests({ isEnabled: async () => true, files: createSecretFiles({ directory: path.join(root, 'secrets') }), saved });
    await expect(requests.execute('secret.list', {}, { directory: '/repo' })).resolves.toMatchObject({ global: ['NPM_TOKEN'] });
  });

  it('says an isolated space keeps no saved secrets, so every value is asked on the card', async () => {
    const { requests } = await createListing({ space: true });
    const listed = await requests.execute('secret.list', {}, { directory: '/repo' });
    expect(listed).toMatchObject({ project: [], global: [] });
    expect(listed.note).toContain('isolated space');
  });

  it('refuses while the tool is turned off', async () => {
    const { requests } = await createListing({ enabled: false });
    await expect(requests.execute('secret.list', {}, { directory: '/repo' })).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe('secret files', () => {
  it('removes a file whose write failed partway', async () => {
    const { directory } = await createHarness();
    const failing = {
      ...fs,
      writeFile: async (file, value, options) => {
        await fs.writeFile(file, String(value).slice(0, 3), options);
        throw new Error('ENOSPC');
      },
    };
    const files = createSecretFiles({ directory, fsPromises: failing });

    await expect(files.write('secret-value')).rejects.toThrow('ENOSPC');
    expect(await fs.readdir(directory)).toEqual([]);
  });

  it('sweeps files older than 24 hours and keeps the rest', async () => {
    let now = Date.now();
    const { files } = await createHarness({ now: () => now });
    const old = await files.write('old');
    const past = new Date(now - SECRET_FILE_LIFETIME_MS - 1000);
    await fs.utimes(old, past, past);
    const fresh = await files.write('fresh');

    await files.sweep();

    await expect(fs.access(old)).rejects.toBeTruthy();
    await expect(fs.readFile(fresh, 'utf8')).resolves.toBe('fresh');
    now += SECRET_FILE_LIFETIME_MS + 1000;
    await files.sweep();
    await expect(fs.access(fresh)).rejects.toBeTruthy();
  });
});
