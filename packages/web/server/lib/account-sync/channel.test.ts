import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { ChannelMessage } from '@openchamber/account-core';
import { afterEach, describe, expect, it } from 'vitest';

import { createSyncChannel } from './channel.js';
import { startFakeSyncServer, type FakeSyncServer } from './test-support/fake-sync-server.js';
import { createInstance } from './test-support/instance.js';
import { newSharedKeyring } from './test-support/test-keys.js';

let server: FakeSyncServer | null = null;
let root: string | null = null;

afterEach(async () => {
  await server?.close();
  if (root) await fs.rm(root, { recursive: true, force: true });
});

describe('sync channel', () => {
  it('opens nothing when it is stopped while the token is read', async () => {
    server = await startFakeSyncServer();
    const url = `${server.url.replace('http', 'ws')}/v1/account/channel`;
    const opened: string[] = [];
    let release: (token: string) => void = () => undefined;
    const stopped = createSyncChannel({
      url, token: () => new Promise<string>((resolve) => { release = resolve; }), onMessage: () => undefined, onOpen: () => { opened.push('stopped'); },
    });
    stopped.start();
    stopped.stop();
    release(server.addDevice('device_stopped_00000000'));

    const token = server.addDevice('device_running_00000000');
    await new Promise<void>((resolve) => {
      const running = createSyncChannel({ url, token: async () => token, onMessage: () => undefined, onOpen: () => { opened.push('running'); running.stop(); resolve(); } });
      running.start();
    });
    expect(opened).toEqual(['running']);
  });

  it('tells the other device which namespace moved', async () => {
    server = await startFakeSyncServer();
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-sync-channel-'));
    const shared = newSharedKeyring();
    const writer = createInstance({
      url: server.url, token: server.addDevice('device_writer_000000000'), deviceId: 'device_writer_000000000', shared,
      dataDir: path.join(root, 'data'), folder: path.join(root, 'folder'),
    });
    await fs.mkdir(path.join(root, 'folder', 'p1'), { recursive: true });
    await writer.write('p1/note.md', 'hello');

    const readerToken = server.addDevice('device_reader_000000000');
    let opened: () => void = () => undefined;
    const open = new Promise<void>((resolve) => { opened = resolve; });
    let received: (message: ChannelMessage) => void = () => undefined;
    const message = new Promise<ChannelMessage>((resolve) => { received = resolve; });
    const channel = createSyncChannel({
      url: `${server.url.replace('http', 'ws')}/v1/account/channel`,
      token: async () => readerToken,
      onMessage: (next) => received(next),
      onOpen: () => opened(),
    });
    channel.start();
    await open;
    await writer.sync();
    expect(await message).toEqual({ t: 'sync', namespace: 'sync-test', version: 1 });
    channel.stop();
  });
});
