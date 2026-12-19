import fs from 'node:fs/promises';
import path from 'node:path';

import { fromBase64Url } from '@openchamber/account-core';
import express from 'express';
import { expect, it } from 'vitest';

import { ACCOUNT_API_URL_ENV } from '../openchamber-account/endpoint.js';
import { createProjectConfigRuntime } from '../projects/project-config.js';
import { isString } from '../shared/object-guards.js';
import { createTasksSyncAdapter } from './adapters/tasks.js';
import { createAccountSyncServer, type AccountKeysProvider, type EngineKeys } from './server.js';
import { knowledgePair, taskInput } from './test-support/knowledge.js';
import { createTestKeys } from './test-support/test-keys.js';

it('keeps paused tasks with this machine when it signs out and registers again under new ids', async () => {
  // A runs its own engine; B is driven by the account sync server, so its machine gets no adapter here.
  const pair = await knowledgePair((machine) => machine.homeDir.endsWith('a') ? [createTasksSyncAdapter(machine)] : []);
  const { a, b, server, shared } = pair;
  const accountId = 'acc_tasks';
  const cleanups: (() => Promise<void>)[] = [];
  const newStore = () => createProjectConfigRuntime({ fsPromises: fs, path, projectsDirPath: path.join(b.homeDir, 'projects'), storageIdOf: b.projectIdentityRuntime.storageIdOf });
  const boot = async (store: ReturnType<typeof newStore>) => {
    let announce: Parameters<AccountKeysProvider['onKeys']>[0] = () => {};
    let token = '';
    const sync = createAccountSyncServer({
      dataDir: b.dataDir, isIdle: () => true, broadcast: () => {}, readPolicy: () => ({ accountSync: true, accountSyncSecrets: false }),
      env: { [ACCOUNT_API_URL_ENV]: server.url }, logger: { info: () => {}, warn: () => {} },
      keys: {
        onKeys: (listener) => { announce = listener; return () => {}; },
        onChannel: () => () => {},
        syncCredential: () => ({ accountId, apiUrl: server.url, token }),
      },
      adapters: (device) => [createTasksSyncAdapter({ ...b, projectConfigRuntime: store, deviceId: device.deviceId }, device.previousDeviceIds)],
    });
    const app = express();
    sync.registerRoutes(app);
    const http = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => { http.once('listening', resolve); });
    const address = http.address();
    if (address === null || isString(address)) throw new Error('Expected a TCP address');
    const { port } = address;
    const post = async (route: string, body: Record<string, string>) => {
      const response = await fetch(`http://127.0.0.1:${port}/api/openchamber-account/sync/${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      expect(response.status).toBe(200);
    };
    const stop = async () => {
      await sync.stop();
      await new Promise((resolve) => { http.close(resolve); });
    };
    await sync.start();
    return {
      stop,
      signIn: async (deviceId: string) => {
        token = server.addDevice(deviceId);
        const keys: EngineKeys = { ...createTestKeys(deviceId, shared), initialKey: () => fromBase64Url(shared.keys['1'] ?? '') };
        announce(accountId, keys);
        await expect.poll(() => sync.status()).not.toBeNull();
      },
      signOut: async () => {
        announce(accountId, null);
        await sync.forgetKeyspace(shared.keyspace);
      },
      syncNow: () => post('now', { namespace: 'tasks' }),
      takeAccount: () => post('first-sync', { choice: 'account' }),
    };
  };
  const onA = async () => Object.fromEntries((await a.projectConfigRuntime.listScheduledTasks(a.project)).map((task) => [task.name, task]));
  try {
    const store = newStore();
    await store.upsertScheduledTask(b.project, { ...taskInput, name: 'Draft', enabled: false }, { origin: 'user' });
    const first = await boot(store);
    cleanups.push(first.stop);
    await first.signIn('device_tasks_b_first_0000');
    await first.syncNow();
    await store.upsertScheduledTask(b.project, { ...taskInput, name: 'Paused', enabled: false }, { origin: 'user' });
    await first.syncNow();
    await a.engine.syncAll();
    const { task: foreign } = await a.projectConfigRuntime.upsertScheduledTask(a.project, { ...taskInput, name: 'Foreign', enabled: false }, { origin: 'user' });
    await a.engine.syncAll();
    await first.syncNow();
    expect(await onA()).toMatchObject({ Draft: { runsOn: 'device_tasks_b_first_0000' }, Paused: { runsOn: 'device_tasks_b_first_0000' }, Foreign: { runsOn: a.deviceId } });

    await first.signOut();
    const { task: enabled } = await store.upsertScheduledTask(b.project, { ...taskInput, name: 'Foreign', id: foreign.id, enabled: true }, { origin: 'user' });
    expect(enabled.runsOn).toBe(a.deviceId);
    await store.upsertScheduledTask(b.project, { ...taskInput, name: 'Foreign', id: foreign.id, enabled: false }, { origin: 'user' });
    await store.upsertScheduledTask(b.project, { ...taskInput, name: 'Signed out', enabled: false }, { origin: 'user' });

    await first.signIn('device_tasks_b_second_000');
    await first.syncNow();
    await first.takeAccount();
    await first.syncNow();
    await first.syncNow();
    await a.engine.syncAll();
    expect(await onA()).toMatchObject({
      Draft: { enabled: false, runsOn: 'device_tasks_b_second_000' }, Paused: { enabled: false, runsOn: 'device_tasks_b_second_000' },
      'Signed out': { enabled: false, runsOn: 'device_tasks_b_second_000' }, Foreign: { enabled: false, runsOn: a.deviceId },
    });
    for (const [name, task] of Object.entries(await onA())) expect([name, a.projectConfigRuntime.ownsScheduledTask(task)]).toEqual([name, name === 'Foreign']);

    await first.stop();
    cleanups.pop();
    const second = await boot(newStore());
    cleanups.push(second.stop);
    await second.signIn('device_tasks_b_third_0000');
    await second.syncNow();
    await a.engine.syncAll();
    expect(await onA()).toMatchObject({ Draft: { runsOn: 'device_tasks_b_third_0000' }, Paused: { runsOn: 'device_tasks_b_third_0000' }, Foreign: { runsOn: a.deviceId } });
  } finally {
    for (const cleanup of cleanups) await cleanup();
    await pair.stop();
  }
});
