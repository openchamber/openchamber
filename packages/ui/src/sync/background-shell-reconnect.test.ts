import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { opencodeClient } from '@/lib/opencode/client';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { ChildStoreManager } from './child-store';
import { createEventRoutingIndex } from './event-routing-index';
import { applyBackgroundShellEvents, refreshTrackedBackgroundShells, resetBackgroundShells, stopTrackedBackgroundShells, useBackgroundShellsStore } from './background-shells';
import { handleEvent } from './sync-event-dispatch';

const shell = (id: string, sessionID: string) => ({
  id, sessionID, command: `run ${id}`, file: `/tmp/${id}.out`, startedAt: 1000,
});

const start = (directory: string, id: string, sessionID: string) => {
  applyBackgroundShellEvents(directory, [{
    type: 'shell.started', properties: { shell: shell(id, sessionID) },
  }]);
};

const waitForRemoval = (shellID: string) => new Promise<void>((resolve) => {
  if (!useBackgroundShellsStore.getState().byId.has(shellID)) { resolve(); return; }
  const unsubscribe = useBackgroundShellsStore.subscribe((state) => {
    if (state.byId.has(shellID)) return;
    unsubscribe();
    resolve();
  });
});

const signal = () => {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
};

let childStores: ChildStoreManager;

beforeEach(() => {
  resetBackgroundShells();
  childStores = new ChildStoreManager();
});

afterEach(() => {
  resetBackgroundShells();
});

test('a server reconnect clears stale commands only in directories it reads successfully', async () => {
  start('/repo', 'sh_gone', 'ses_root');
  start('/other', 'sh_kept', 'ses_other');
  const reads: string[] = [];
  const readBoth = signal();
  const list = spyOn(opencodeClient, 'listRunningShells').mockImplementation(async (directory) => {
    reads.push(directory);
    if (reads.length === 2) readBoth.resolve();
    if (directory === '/other') throw new Error('offline');
    return { directory, shells: [] };
  });
  const media = spyOn(opencodeClient, 'listRunningMediaJobs').mockResolvedValue(null);
  const statuses = spyOn(opencodeClient, 'getActiveSessionStatuses').mockResolvedValue(null);
  const queued = spyOn(childStores, 'refreshAfterStreamRestart').mockReturnValue(new Set());
  try {
    const removed = waitForRemoval('sh_gone');
    handleEvent('global', { type: 'server.connected', properties: {} }, childStores, createEventRoutingIndex(), getRuntimeKey());
    await Promise.all([removed, readBoth.promise]);
    expect(reads.sort()).toEqual(['/other', '/repo']);
    expect([...useBackgroundShellsStore.getState().byId.keys()]).toEqual(['sh_kept']);
  } finally {
    list.mockRestore();
    media.mockRestore();
    statuses.mockRestore();
    queued.mockRestore();
  }
});

test('tracked recovery skips queued directories and shares an overlapping read', async () => {
  start('/repo', 'sh_gone', 'ses_root');
  start('/other', 'sh_kept', 'ses_other');
  const reads: string[] = [];
  const started = signal();
  let finish: (value: { directory: string; shells: [] }) => void = () => {};
  const list = spyOn(opencodeClient, 'listRunningShells').mockImplementation((directory) => {
    reads.push(directory);
    started.resolve();
    return new Promise((resolve) => { finish = resolve; });
  });
  try {
    const first = refreshTrackedBackgroundShells(new Set(['/other']));
    const second = refreshTrackedBackgroundShells(new Set(['/other']));
    await started.promise;
    expect(reads).toEqual(['/repo']);
    finish({ directory: '/repo', shells: [] });
    await Promise.all([first, second]);
    expect([...useBackgroundShellsStore.getState().byId.keys()]).toEqual(['sh_kept']);
  } finally {
    list.mockRestore();
  }
});

test('a grouped stop failure retires only directories a recovery read confirms empty', async () => {
  start('/repo', 'sh_gone', 'ses_root');
  start('/other', 'sh_kept', 'ses_other');
  const readBoth = signal();
  const reads: string[] = [];
  const stop = spyOn(opencodeClient, 'stopBackgroundShells').mockRejectedValue(new Error('offline'));
  const list = spyOn(opencodeClient, 'listRunningShells').mockImplementation(async (directory) => {
    reads.push(directory);
    if (reads.length === 2) readBoth.resolve();
    if (directory === '/other') throw new Error('offline');
    return { directory, shells: [] };
  });
  try {
    const removed = waitForRemoval('sh_gone');
    await expect(stopTrackedBackgroundShells({
      sessionID: 'ses_root',
      shells: [
        { shellID: 'sh_gone', shellDirectory: '/repo', command: 'run sh_gone' },
        { shellID: 'sh_kept', shellDirectory: '/other', command: 'run sh_kept' },
      ],
    })).rejects.toThrow('offline');
    await Promise.all([removed, readBoth.promise]);
    expect(reads.sort()).toEqual(['/other', '/repo']);
    expect([...useBackgroundShellsStore.getState().byId.keys()]).toEqual(['sh_kept']);
  } finally {
    stop.mockRestore();
    list.mockRestore();
  }
});
