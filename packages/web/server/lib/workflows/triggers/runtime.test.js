import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createSavedWorkflows } from '../saved.js';
import { createWorkflowTriggers } from './runtime.js';
import { createTriggerStore, triggerKeyOf } from './store.js';

const CRON = "export const meta = { name: 'nightly', description: 'Nightly check', triggers: [{ cron: '0 9 * * *', timezone: 'UTC' }] }\nreturn args.trigger.kind\n";
const EVENT = "export const meta = { name: 'on-merge', description: 'After a merge', triggers: [{ event: 'github/pr-merged', args: { repo: 'o/r' } }] }\nreturn args.trigger\n";

const folders = [];

const enable = async (triggers, directory, name) => {
  const listed = (await triggers.describe(directory)).find((workflow) => workflow.name === name);
  return triggers.setEnabled({ directory, name, enabled: true, fingerprint: listed.fingerprint });
};

const setup = async ({ dataDir, project, waits = new Map(), openRuns = async () => 0, isEnabled = async () => true, openCodeReady } = {}) => {
  const counter = { open: null };
  const data = dataDir ?? await fs.mkdtemp(path.join(os.tmpdir(), 'wf-triggers-data-'));
  const directory = project ?? await fs.mkdtemp(path.join(os.tmpdir(), 'wf-triggers-project-'));
  folders.push(data, directory);
  const started = [];
  const events = {
    stopRestored: async (owners) => { for (const owner of owners) waits.delete(owner); },
    has: vi.fn(async (owner) => waits.has(owner)),
    start: vi.fn(async (owner, input) => { waits.set(owner, input); }),
    stop: async (owner) => { waits.delete(owner); },
  };
  const triggers = createWorkflowTriggers({
    store: createTriggerStore({ fsPromises: fs, path, dataDir: data }),
    saved: createSavedWorkflows({ fsPromises: fs, path }),
    startRun: async (input) => {
      started.push(input);
      return { runId: `wf_run${started.length}aaaaaaaa` };
    },
    openRuns: async (key) => counter.open ?? openRuns(key),
    isEnabled,
    openCodeReady,
    events,
  });
  const write = async (name, text) => {
    await fs.mkdir(path.join(directory, '.openchamber', 'workflows'), { recursive: true });
    await fs.writeFile(path.join(directory, '.openchamber', 'workflows', `${name}.js`), text);
  };
  await triggers.start();
  await triggers.drainAll();
  return { triggers, started, waits, write, directory, dataDir: data, counter, hasWait: events.has, startWait: events.start };
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(new Date('2026-12-03T08:59:00Z'));
});

afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(folders.splice(0).map((folder) => fs.rm(folder, { recursive: true, force: true })));
});

describe('workflow triggers', () => {
  it('removes waits for changed and deleted workflows on restart and keeps approved waits', async () => {
    const { triggers, write, waits, dataDir, directory } = await setup();
    for (const name of ['changed', 'deleted', 'valid']) {
      await write(name, EVENT.replace('on-merge', name));
      await enable(triggers, directory, name);
    }
    const valid = [...waits.keys()].at(-1);
    triggers.stop();
    await write('changed', `${EVENT.replace('on-merge', 'changed')}\n`);
    await fs.unlink(path.join(directory, '.openchamber/workflows/deleted.js'));
    const restarted = await setup({ dataDir, project: directory, waits });
    expect([...waits.keys()]).toEqual([valid]);
    expect(restarted.startWait).not.toHaveBeenCalled();
    restarted.triggers.stop();
  });

  it('keeps a restored event wait through a temporary file read error', async () => {
    const { triggers, write, waits, dataDir, directory } = await setup();
    await write('on-merge', EVENT);
    await enable(triggers, directory, 'on-merge');
    const [owner] = waits.keys();
    triggers.stop();
    const file = path.join(directory, '.openchamber/workflows/on-merge.js');
    await fs.unlink(file);
    await fs.mkdir(file);
    const restarted = await setup({ dataDir, project: directory, waits });
    expect(waits.has(owner)).toBe(true);
    await fs.rmdir(file);
    await write('on-merge', EVENT);
    await restarted.triggers.start();
    expect(restarted.startWait).not.toHaveBeenCalled();
    restarted.triggers.stop();
  });

  it.each([
    ['delivers it once when the approved file is back', EVENT, 1],
    ['discards it when the file changed', `${EVENT}\n`, 0],
    ['discards it when the file is gone', null, 0],
  ])('holds a ready wake through repeated file read errors and %s', async (_, recovered, runs) => {
    const { triggers, write, waits, dataDir, directory } = await setup();
    await write('on-merge', EVENT);
    await enable(triggers, directory, 'on-merge');
    const [owner] = waits.keys();
    triggers.stop();
    const file = path.join(directory, '.openchamber/workflows/on-merge.js');
    await fs.unlink(file);
    await fs.mkdir(file);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const restarted = await setup({ dataDir, project: directory, waits });
    try {
      const settled = vi.fn();
      const wake = { description: 'PR merged: #4', metadata: { outcome: 'fired' } };
      const delivery = restarted.triggers.receiveWake(owner, wake, 'wait_1');
      void delivery.then(settled, settled);
      await vi.advanceTimersByTimeAsync(5 * 60_000);
      await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(2));
      expect(settled).not.toHaveBeenCalled();

      await fs.rmdir(file);
      if (recovered !== null) await write('on-merge', recovered);
      await vi.advanceTimersByTimeAsync(5 * 60_000);
      await expect(delivery).resolves.toBe(true);
      await expect(restarted.triggers.receiveWake(owner, wake, 'wait_1')).resolves.toBe(true);
      expect(restarted.started).toHaveLength(runs);
    } finally {
      restarted.triggers.stop();
      warn.mockRestore();
    }
  });

  it.each([
    ['after a reconnect saw the read error', true, EVENT, 1],
    ['when the delivery itself meets the read error', false, EVENT, 1],
    ['and discards it when the file changed', false, `${EVENT}\n`, 0],
  ])('holds a wake of a running trigger while its file cannot be read, %s', async (_, reconnect, recovered, runs) => {
    const { triggers, started, write, waits, directory } = await setup();
    await write('on-merge', EVENT);
    await enable(triggers, directory, 'on-merge');
    const [owner] = waits.keys();
    const file = path.join(directory, '.openchamber/workflows/on-merge.js');
    await fs.unlink(file);
    await fs.mkdir(file);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      if (reconnect) await triggers.start();
      const settled = vi.fn();
      const wake = { description: 'PR merged: #4', metadata: { outcome: 'fired' } };
      const delivery = triggers.receiveWake(owner, wake, 'wait_1');
      void delivery.then(settled, settled);
      await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
      await triggers.flush();
      expect(settled).not.toHaveBeenCalled();
      expect(waits.has(owner)).toBe(true);

      await fs.rmdir(file);
      await write('on-merge', recovered);
      await vi.advanceTimersByTimeAsync(5 * 60_000);
      await expect(delivery).resolves.toBe(true);
      await expect(triggers.receiveWake(owner, wake, 'wait_1')).resolves.toBe(true);
      expect(started).toHaveLength(runs);
    } finally {
      triggers.stop();
      warn.mockRestore();
    }
  });

  it('keeps a queued event while the file cannot be read and starts it once it can', async () => {
    const { triggers, started, write, waits, directory, counter } = await setup();
    await write('on-merge', EVENT);
    await enable(triggers, directory, 'on-merge');
    counter.open = 1;
    await triggers.receiveWake([...waits.keys()][0], { description: 'PR merged: #4', metadata: { outcome: 'fired' } }, 'wait_1');
    counter.open = 0;
    const file = path.join(directory, '.openchamber/workflows/on-merge.js');
    await fs.unlink(file);
    await fs.mkdir(file);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await triggers.drain(triggerKeyOf(directory, 'on-merge'));
      expect(started).toEqual([]);
      await fs.rmdir(file);
      await write('on-merge', EVENT);
      await vi.advanceTimersByTimeAsync(5 * 60_000);
      await vi.waitFor(() => expect(started).toHaveLength(1));
    } finally {
      triggers.stop();
      warn.mockRestore();
    }
  });

  it('leaves a held wake undelivered when the server stops', async () => {
    const { triggers, write, waits, dataDir, directory } = await setup();
    await write('on-merge', EVENT);
    await enable(triggers, directory, 'on-merge');
    const [owner] = waits.keys();
    triggers.stop();
    const file = path.join(directory, '.openchamber/workflows/on-merge.js');
    await fs.unlink(file);
    await fs.mkdir(file);
    const restarted = await setup({ dataDir, project: directory, waits });
    const delivery = restarted.triggers.receiveWake(owner, { description: 'PR merged: #4', metadata: {} }, 'wait_1');
    restarted.triggers.stop();
    await expect(delivery).rejects.toThrow('shutting down');
  });

  it('rechecks readiness after looking up an event wait and resumes the same fingerprint once', async () => {
    let connected = true;
    const { triggers, waits, write, directory, hasWait, startWait } = await setup({ openCodeReady: () => connected });
    await write('on-merge', EVENT);
    await enable(triggers, directory, 'on-merge');
    const [owner] = waits.keys();
    waits.delete(owner);
    startWait.mockClear();
    hasWait.mockImplementationOnce(async () => {
      connected = false;
      return false;
    });

    await triggers.receiveCompletion(owner);
    await triggers.receiveCompletion(owner);
    expect(startWait).not.toHaveBeenCalled();

    connected = true;
    await Promise.all([triggers.start(), triggers.receiveCompletion(owner), triggers.start()]);
    expect(startWait).toHaveBeenCalledTimes(1);
    expect(waits.has(owner)).toBe(true);
  });

  it('does not start an event wait from a retry timer while OpenCode is disconnected', async () => {
    let connected = true;
    const { triggers, write, directory, startWait } = await setup({ openCodeReady: () => connected });
    await write('on-merge', EVENT);
    startWait.mockRejectedValueOnce(new Error('wait service unavailable'));
    await enable(triggers, directory, 'on-merge');
    expect(startWait).toHaveBeenCalledTimes(1);

    connected = false;
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(startWait).toHaveBeenCalledTimes(1);

    connected = true;
    await triggers.start();
    expect(startWait).toHaveBeenCalledTimes(2);
  });

  it('lists and approves while disconnected, then arms the trigger once after connect', async () => {
    let connected = false;
    const { triggers, write, directory, dataDir, startWait } = await setup({ openCodeReady: () => connected });
    await write('on-merge', EVENT);
    await expect(enable(triggers, directory, 'on-merge')).resolves.toMatchObject({ approval: 'on' });
    expect(await triggers.describe(directory)).toMatchObject([{ approval: 'on' }]);
    expect(startWait).not.toHaveBeenCalled();
    await expect(fs.readdir(path.join(dataDir, 'workflow-trigger-claims'))).rejects.toMatchObject({ code: 'ENOENT' });

    connected = true;
    await Promise.all([triggers.start(), triggers.describe(directory)]);
    expect(startWait).toHaveBeenCalledTimes(1);
  });

  it('does not start a saved workflow until this machine turned its triggers on', async () => {
    const { triggers, started, write, directory } = await setup();
    await write('nightly', CRON);
    expect(await triggers.describe(directory)).toMatchObject([{ name: 'nightly', approval: 'off', triggers: [{ cron: '0 9 * * *', nextFireAt: null }] }]);
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect(started).toEqual([]);
  });

  it('starts the run on its schedule with the scheduled time as args, ', async () => {
    const { triggers, started, write, directory } = await setup();
    await write('nightly', CRON);
    await enable(triggers, directory, 'nightly');
    expect((await triggers.describe(directory))[0]).toMatchObject({ approval: 'on', triggers: [{ nextFireAt: Date.parse('2026-12-03T09:00:00Z') }] });

    await vi.advanceTimersByTimeAsync(60_000);
    await triggers.flush();
    expect(started).toHaveLength(1);
    expect(started[0]).toMatchObject({
      directory,
      args: { trigger: { kind: 'cron', cron: '0 9 * * *', timezone: 'UTC', scheduledFor: '2026-12-03T09:00:00.000Z' } },
      trigger: { index: 0, kind: 'cron' },
    });
    expect((await triggers.describe(directory))[0].lastFire).toMatchObject({ outcome: 'started', runId: 'wf_run1aaaaaaaa' });

    await vi.advanceTimersByTimeAsync(24 * 60 * 60_000);
    await triggers.flush();
    expect(started).toHaveLength(2);
  });

  it('starts the run on its schedule after the machine slept before it (#8196)', async () => {
    vi.setSystemTime(new Date('2026-12-02T18:45:00Z'));
    const { triggers, started, write, directory } = await setup();
    await write('nightly', CRON);
    await enable(triggers, directory, 'nightly');
    await vi.advanceTimersByTimeAsync(60_000);

    vi.setSystemTime(new Date('2026-12-03T08:42:00Z'));
    await vi.advanceTimersByTimeAsync(18 * 60_000);
    await triggers.flush();
    expect(started).toHaveLength(1);
    expect(started[0].args.trigger.scheduledFor).toBe('2026-12-03T09:00:00.000Z');
  });

  it('runs a schedule once after a sleep over several of its slots', async () => {
    vi.setSystemTime(new Date('2026-12-02T18:45:00Z'));
    const { triggers, started, write, directory } = await setup();
    await write('nightly', CRON.replace('0 9 * * *', '0 * * * *'));
    await enable(triggers, directory, 'nightly');
    await vi.advanceTimersByTimeAsync(60_000);

    vi.setSystemTime(new Date('2026-12-03T00:30:00Z'));
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    await triggers.flush();
    expect(started.map((run) => run.args.trigger.scheduledFor)).toEqual(['2026-12-02T19:00:00.000Z']);
  });

  it('leaves a slot unclaimed during an OpenCode outage and runs the next slot after reconnect', async () => {
    let connected = true;
    const { triggers, started, write, directory, dataDir } = await setup({ openCodeReady: () => connected });
    await write('nightly', CRON.replace('0 9 * * *', '* * * * *'));
    await enable(triggers, directory, 'nightly');

    connected = false;
    await vi.advanceTimersByTimeAsync(60_000);
    await triggers.flush();
    expect(started).toEqual([]);
    await expect(fs.readdir(path.join(dataDir, 'workflow-trigger-claims'))).rejects.toMatchObject({ code: 'ENOENT' });

    connected = true;
    await vi.advanceTimersByTimeAsync(60_000);
    await triggers.flush();
    expect(started.map((run) => run.args.trigger.scheduledFor)).toEqual(['2026-12-03T09:01:00.000Z']);
  });

  it('refuses to approve a file that changed after the user saw it', async () => {
    const { triggers, write, directory } = await setup();
    await write('nightly', CRON);
    const [listed] = await triggers.describe(directory);
    await write('nightly', CRON.replace('return', 'log("changed")\nreturn'));
    await expect(triggers.setEnabled({ directory, name: 'nightly', enabled: true, fingerprint: listed.fingerprint })).rejects.toMatchObject({ statusCode: 409 });
    expect((await triggers.describe(directory))[0].approval).toBe('off');
  });

  it('stops firing when the file changes after the approval, until it is turned on again', async () => {
    const { triggers, started, write, directory } = await setup();
    await write('nightly', CRON);
    await enable(triggers, directory, 'nightly');
    await write('nightly', CRON.replace('return', 'log("changed")\nreturn'));
    await vi.advanceTimersByTimeAsync(60_000);
    await triggers.flush();
    expect(started).toEqual([]);
    expect((await triggers.describe(directory))[0]).toMatchObject({ approval: 'outdated', lastFire: { outcome: 'skipped' } });
  });

  it('skips a fire while the workflow already has as many open runs as meta.concurrency allows', async () => {
    const { triggers, started, write, directory } = await setup({ openRuns: async () => 1 });
    await write('nightly', CRON);
    await enable(triggers, directory, 'nightly');
    await vi.advanceTimersByTimeAsync(60_000);
    await triggers.flush();
    expect(started).toEqual([]);
    expect((await triggers.describe(directory))[0].lastFire).toMatchObject({ outcome: 'skipped', reason: expect.stringContaining('meta.concurrency allows 1') });
  });

  it('subscribes an event trigger and starts a run with what the event reported, then waits again', async () => {
    const { triggers, started, waits, write, directory } = await setup();
    await write('on-merge', EVENT);
    await enable(triggers, directory, 'on-merge');
    const [[owner, wait]] = [...waits];
    expect(wait).toEqual({ directory, source: 'github/pr-merged', args: { repo: 'o/r' } });

    expect(await triggers.receiveWake('ses_someone', { text: '', description: '', metadata: {} }, 'k')).toBe(false);
    waits.delete(owner);
    const wake = { text: 'x', description: 'PR merged: #4', metadata: { source: 'openchamber-wait', outcome: 'fired', summary: '#4 merged', waitId: 'wait_1' } };
    expect(await triggers.receiveWake(owner, wake, 'wait_1')).toBe(true);
    await triggers.flush();
    expect(started[0].args).toEqual({ trigger: { kind: 'event', source: 'github/pr-merged', args: { repo: 'o/r' }, outcome: 'fired', summary: '#4 merged', waitId: 'wait_1', description: 'PR merged: #4' } });

    await vi.advanceTimersByTimeAsync(1_000);
    expect(waits.has(owner)).toBe(true);
    expect(await triggers.receiveWake(owner, wake, 'wait_1')).toBe(true);
    await triggers.flush();
    expect(started).toHaveLength(1);

    await triggers.setEnabled({ directory, name: 'on-merge', enabled: false });
    expect(waits.size).toBe(0);
  });

  it('queues events past the limit on disk, starts them as runs end, and drops the oldest past five', async () => {
    let connected = true;
    const { triggers, started, waits, write, directory, dataDir, counter } = await setup({ openCodeReady: () => connected });
    await write('on-merge', EVENT);
    await enable(triggers, directory, 'on-merge');
    const [owner] = waits.keys();
    const wake = (n) => ({ description: `PR merged: #${n}`, metadata: { outcome: 'fired', summary: `#${n} merged` } });
    counter.open = 1;
    for (let n = 1; n <= 7; n += 1) await triggers.receiveWake(owner, wake(n), `wait_${n}`);
    await triggers.flush();
    expect(started).toEqual([]);
    const [listed] = await triggers.describe(directory);
    expect(listed).toMatchObject({ queued: 5, lastFire: { outcome: 'skipped', reason: expect.stringContaining('the oldest one') } });

    connected = false;
    counter.open = 0;
    await triggers.drain(triggerKeyOf(directory, 'on-merge'));
    expect(started).toEqual([]);
    expect((await triggers.describe(directory))[0].queued).toBe(5);

    const restarted = await setup({ dataDir, project: directory });
    await restarted.triggers.flush();
    expect(restarted.started.map((run) => run.args.trigger.summary)).toEqual(['#3 merged', '#4 merged', '#5 merged', '#6 merged', '#7 merged']);
    expect((await restarted.triggers.describe(directory))[0].queued).toBe(0);
  });

  it('can retry the same wake when OpenCode disconnects during trigger admission', async () => {
    let connected = true;
    let disconnectOnRead = true;
    const { triggers, started, waits, write, directory } = await setup({
      openCodeReady: () => connected,
      openRuns: async () => {
        if (disconnectOnRead) connected = false;
        return 0;
      },
    });
    await write('on-merge', EVENT);
    await enable(triggers, directory, 'on-merge');
    const [owner] = waits.keys();
    const wake = { description: 'PR merged: #4', metadata: { outcome: 'fired' } };

    await expect(triggers.receiveWake(owner, wake, 'wait_1')).rejects.toThrow('OpenCode is not ready');
    expect(started).toEqual([]);

    disconnectOnRead = false;
    connected = true;
    await expect(triggers.receiveWake(owner, wake, 'wait_1')).resolves.toBe(true);
    expect(started).toHaveLength(1);
  });

  it('drops a waiting event when the file changed and was allowed again before a slot freed', async () => {
    const { triggers, started, waits, write, directory, counter } = await setup();
    await write('on-merge', EVENT);
    await enable(triggers, directory, 'on-merge');
    counter.open = 1;
    await triggers.receiveWake([...waits.keys()][0], { description: 'PR merged: #1', metadata: { outcome: 'fired' } }, 'wait_1');
    await triggers.flush();
    await write('on-merge', EVENT.replace('return', 'log("v2")\nreturn'));
    await enable(triggers, directory, 'on-merge');
    counter.open = 0;
    await triggers.drain(triggerKeyOf(directory, 'on-merge'));
    expect(started).toEqual([]);
    expect((await triggers.describe(directory))[0]).toMatchObject({ queued: 0, lastFire: { outcome: 'skipped', reason: expect.stringContaining('changed or was turned off') } });
  });

  it('starts one run when two servers on one data folder fire the same occurrence', async () => {
    const first = await setup();
    await first.write('nightly', CRON);
    await enable(first.triggers, first.directory, 'nightly');
    const second = await setup({ dataDir: first.dataDir, project: first.directory });
    await vi.advanceTimersByTimeAsync(60_000);
    await Promise.all([first.triggers.flush(), second.triggers.flush()]);
    expect(first.started.length + second.started.length).toBe(1);
  });
});
