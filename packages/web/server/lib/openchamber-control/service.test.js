import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';

import { createOpenChamberControlService } from './service.js';
import { OpenChamberControlError } from './error.js';
import { createScheduledTaskService } from '../scheduled-tasks/service.js';
import { createChatsScope } from '../scheduled-tasks/chats-scope.js';
import { createExistingSessionTasks } from '../scheduled-tasks/existing-session.js';
import { createProjectConfigRuntime } from '../projects/project-config.js';
import { loopFingerprint, parseLoopDefinition } from '../scheduled-tasks/loops.js';
import { createPrWatchRuntime } from '../pr-watch/runtime.js';
import { createLaterPages } from './later-pages.js';

const createPersistedScheduleService = async (schedule) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-control-schedule-'));
  let failRename = false;
  let syncsUntilFailure = 0;
  let syncWritesState = false;
  const config = createProjectConfigRuntime({
    fsPromises: {
      ...fs,
      rename: async (...args) => {
        if (failRename) throw new Error('fixture atomic rename failed');
        return fs.rename(...args);
      },
    },
    path,
    projectsDirPath: root,
  });
  const history = {
    createdAt: 100, lastRunAt: 150, lastDurationMs: 20,
    lastStatus: 'sent', lastSessionId: 'ses_history', lastScheduledFor: 140,
  };
  const task = {
    id: 'task-persisted', name: 'Keep this name', enabled: false,
    schedule: { ...schedule, timezone: 'Pacific/Auckland' },
    execution: { prompt: 'Keep this prompt', providerID: 'provider', modelID: 'model', agent: 'build', variant: 'high' },
    runInWorktree: true, baseBranch: 'main', cleanupWorktree: false, state: { ...history, updatedAt: 200 },
  };
  const unrelated = { ...task, id: 'task-other', name: 'Other task' };
  const file = config.resolveProjectConfigPath('project-1');
  await fs.writeFile(file, JSON.stringify({ version: 1, custom: { keep: 'settings' }, scheduledTasks: [task, unrelated] }));
  const switches = { agentScheduleToolEnabled: true, hubStanding: 'allowed' };
  const readSettingsFromDiskMigrated = async () => ({ projects: [{ id: 'project-1', path: root }], agentScheduleToolEnabled: switches.agentScheduleToolEnabled });
  // Runs once, at the nth 'read' (just before a read of the tasks), 'wait' (right after that read, or in a new task's model check), 'session' (in OpenCode's check of a task's session) or 'standing' (in the recheck of a hub's credential).
  let meanwhile = null;
  const inTheWait = async (at) => {
    if (meanwhile?.at !== at || --meanwhile.nth > 0) return;
    const { write } = meanwhile;
    meanwhile = null;
    await write();
  };
  const runNow = vi.fn(async () => ({ ok: true, sessionID: 'ses_run' }));
  const scheduledTaskService = createScheduledTaskService({
    readSettingsFromDiskMigrated,
    sanitizeProjects: (projects) => projects,
    projectConfigRuntime: config,
    readModelCatalog: async () => {
      await inTheWait('wait');
      return [{ providerID: 'provider', id: 'model' }];
    },
    // Exercise service and storage together without starting timers or dispatching.
    scheduledTasksRuntime: {
      validateTarget: async () => {
        await inTheWait('session');
        return { directory: root };
      },
      runNow,
      syncProject: async (id) => {
        if (syncsUntilFailure > 0 && --syncsUntilFailure === 0) throw new Error('fixture scheduler sync failed');
        await inTheWait('read');
        if (syncWritesState) {
          for (const { id: taskId } of await config.listScheduledTasks(id)) await config.updateScheduledTaskState(id, taskId, { updatedAt: Date.now() });
        }
        const tasks = await config.listScheduledTasks(id);
        await inTheWait('wait');
        return tasks;
      },
    },
  });
  const upsert = vi.spyOn(scheduledTaskService, 'upsert');
  const { service } = createService({
    scheduledTaskService,
    readSettingsFromDiskMigrated,
    isOpenCodeDirectoryTrusted: async () => true,
  });
  const fromHub = {
    hubCaller: { hub: 'hub-1', hubLabel: 'Laptop' },
    hubStanding: async () => {
      await inTheWait('standing');
      return switches.hubStanding;
    },
  };
  return {
    upsert, runNow, task, history, unrelated, config, switches, root,
    meanwhile: (write, at = 'wait', nth = 1) => { meanwhile = { write, at, nth }; },
    stored: async () => (await config.listScheduledTasks('project-1')).find((entry) => entry.id === task.id),
    update: (input) => service.execute('schedule.update', { projectId: 'project-1', taskId: task.id, ...input }),
    create: (input) => service.execute('schedule.create', { projectId: 'project-1', daily: '09:00', model: 'provider/model', ...input }),
    toggle: (disabled) => service.execute('schedule.toggle', { projectId: 'project-1', taskId: task.id, disabled }),
    hub: {
      update: (input) => service.execute('schedule.update', { projectId: 'project-1', taskId: task.id, ...input }, undefined, fromHub),
      create: (input) => service.execute('schedule.create', { projectId: 'project-1', daily: '09:00', model: 'provider/model', ...input }, undefined, fromHub),
      toggle: (disabled) => service.execute('schedule.toggle', { projectId: 'project-1', taskId: task.id, disabled }, undefined, fromHub),
      remove: () => service.execute('schedule.delete', { projectId: 'project-1', taskId: task.id }, undefined, fromHub),
      run: () => service.execute('schedule.run', { projectId: 'project-1', taskId: task.id }, undefined, fromHub),
    },
    bytes: () => fs.readFile(file, 'utf8'),
    read: async () => JSON.parse(await fs.readFile(file, 'utf8')),
    failWrite: (value) => { failRename = value; },
    failPostSaveSync: () => { syncsUntilFailure = 2; },
    syncWritesState: () => { syncWritesState = true; },
    cleanup: () => fs.rm(root, { recursive: true, force: true }),
  };
};

describe('persisted schedule.update patches', () => {
  it('finds the project by task id without caller scope', async () => {
    const fixture = await createPersistedScheduleService({ kind: 'daily', times: ['09:00'] });
    try {
      await fixture.update({ projectId: undefined, name: 'Located' });
      expect((await fixture.stored()).name).toBe('Located');
    } finally { await fixture.cleanup(); }
  });
  it('turns permission auto-accept on and off through schedule.update and refuses a non-boolean', async () => {
    const fixture = await createPersistedScheduleService({ kind: 'daily', times: ['09:00'] });
    try {
      await fixture.update({ permissionAutoAccept: true });
      expect((await fixture.read()).scheduledTasks[0].execution.permissionAutoAccept).toBe(true);
      await fixture.update({ prompt: 'Still on' });
      expect((await fixture.read()).scheduledTasks[0].execution.permissionAutoAccept).toBe(true);
      await fixture.update({ permissionAutoAccept: false });
      expect((await fixture.read()).scheduledTasks[0].execution).not.toHaveProperty('permissionAutoAccept');
      await expect(fixture.update({ permissionAutoAccept: 'yes' })).rejects.toMatchObject({ statusCode: 400, message: 'permissionAutoAccept must be a boolean' });
      await expect(fixture.update({ permissionAutoAccept: true, targetSessionId: 'ses_existing' })).rejects.toMatchObject({ statusCode: 400 });
    } finally { await fixture.cleanup(); }
  });

  it.each([
    [{ kind: 'once', date: '2099-05-06', time: '09:00' }, { kind: 'once', date: '2099-05-06', time: '13:45', timezone: 'Pacific/Auckland' }],
    [{ kind: 'weekly', weekdays: [1, 4], times: ['09:00'] }, { kind: 'weekly', weekdays: [1, 4], times: ['13:45'], timezone: 'Pacific/Auckland' }],
  ])('persists a time-only patch for %j with identity, settings and history intact', async (schedule, expected) => {
    const fixture = await createPersistedScheduleService(schedule);
    try {
      const result = await fixture.update({ time: '13:45' });
      const saved = await fixture.read();
      expect(result.task.schedule).toEqual(expected);
      expect(saved.scheduledTasks[0]).toMatchObject({ ...fixture.task, schedule: expected, state: fixture.history });
      expect(saved.scheduledTasks[1]).toEqual(fixture.unrelated);
      expect(saved.custom).toEqual({ keep: 'settings' });
      await fixture.update({ time: '14:15', timezone: 'Europe/Kyiv' });
      expect((await fixture.read()).scheduledTasks[0].schedule).toEqual({
        ...expected, ...(schedule.kind === 'once' ? { time: '14:15' } : { times: ['14:15'] }), timezone: 'Europe/Kyiv',
      });
    } finally { await fixture.cleanup(); }
  });

  it.each([
    { once: '2099-07-08', time: '11:30' },
    { weekly: '2,5', time: '11:30' },
    { daily: '11:30' },
    { cron: '30 11 * * *' },
  ])('inherits omitted timezone on schedule replacement %j and accepts an explicit replacement', async (input) => {
    const fixture = await createPersistedScheduleService({ kind: 'once', date: '2099-05-06', time: '09:00' });
    try {
      await fixture.update(input);
      expect((await fixture.read()).scheduledTasks[0].schedule.timezone).toBe('Pacific/Auckland');
      await fixture.update({ ...input, timezone: 'Europe/Kyiv' });
      expect((await fixture.read()).scheduledTasks[0].schedule.timezone).toBe('Europe/Kyiv');
    } finally { await fixture.cleanup(); }
  });

  it.each(['', ' ', '24:00', '12:60', '9:00', 'noon', null, 900])('rejects invalid time %j without changing bytes and permits recovery', async (time) => {
    const fixture = await createPersistedScheduleService({ kind: 'once', date: '2099-05-06', time: '09:00' });
    try {
      const before = await fixture.bytes();
      await expect(fixture.update({ time })).rejects.toMatchObject({ statusCode: 400 });
      expect(fixture.upsert).not.toHaveBeenCalled();
      expect(await fixture.bytes()).toBe(before);
      await fixture.update({ time: '13:45' });
      expect((await fixture.read()).scheduledTasks[0].schedule.time).toBe('13:45');
    } finally { await fixture.cleanup(); }
  });

  it.each([
    [{ kind: 'daily', times: ['09:00'] }, { time: '13:45' }],
    [{ kind: 'cron', cron: '0 9 * * *' }, { time: '13:45' }],
    [{ kind: 'weekly', weekdays: [1, 4], times: ['09:00', '17:00'] }, { time: '13:45' }],
    [{ kind: 'weekly', weekdays: [1, 4], times: ['09:00'] }, { weekly: '1,4', time: '25:00' }],
    [{ kind: 'weekly', weekdays: [1, 4], times: ['09:00'] }, { weekly: '1,4', time: '' }],
    [{ kind: 'once', date: '2099-05-06', time: '09:00' }, { daily: '10:00', time: '13:45' }],
    [{ kind: 'once', date: '2099-05-06', time: '09:00' }, { cron: '0 10 * * *', time: '13:45' }],
    [{ kind: 'once', date: '2099-05-06', time: '09:00' }, { once: '', time: '13:45' }],
    [{ kind: 'once', date: '2099-05-06', time: '09:00' }, { once: '2099-05-06', weekly: '1', time: '13:45' }],
  ])('rejects incompatible or ambiguous patch %j %j before saving', async (schedule, input) => {
    const fixture = await createPersistedScheduleService(schedule);
    try {
      const before = await fixture.bytes();
      await expect(fixture.update(input)).rejects.toMatchObject({ statusCode: 400 });
      expect(fixture.upsert).not.toHaveBeenCalled();
      expect(await fixture.bytes()).toBe(before);
      await fixture.update({ name: 'Recovered' });
      expect((await fixture.read()).scheduledTasks[0].name).toBe('Recovered');
    } finally { await fixture.cleanup(); }
  });

  it.each([
    ['prompt', 20_000, 'execution.prompt is invalid: at most 20000 characters'],
    ['name', 80, 'task.name is invalid: at most 80 characters'],
  ])('refuses a %s over the limit on update and create, and saves one at the limit whole', async (field, limit, message) => {
    const fixture = await createPersistedScheduleService({ kind: 'once', date: '2099-05-06', time: '09:00' });
    try {
      fixture.syncWritesState();
      const withoutState = ({ scheduledTasks, ...rest }) => ({ ...rest, scheduledTasks: scheduledTasks.map(({ state: _state, ...task }) => task) });
      const before = await fixture.read();
      await expect(fixture.update({ [field]: 'x'.repeat(limit + 1) })).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining(message) });
      await expect(fixture.create({ name: 'New', prompt: 'Run', [field]: 'x'.repeat(limit + 1) })).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining(message) });
      const after = await fixture.read();
      expect(withoutState(after)).toEqual(withoutState(before));
      expect(after.scheduledTasks[0].state.updatedAt).not.toBe(before.scheduledTasks[0].state.updatedAt);

      await fixture.update({ [field]: 'x'.repeat(limit) });
      const saved = (await fixture.read()).scheduledTasks[0];
      expect(field === 'name' ? saved.name : saved.execution.prompt).toBe('x'.repeat(limit));
      await fixture.create({ name: 'New', prompt: 'Run', [field]: 'y'.repeat(limit) });
      expect((await fixture.read()).scheduledTasks).toHaveLength(3);
    } finally { await fixture.cleanup(); }
  });

  it('refuses a source branch over 200 characters as a client error, not a server error', async () => {
    const fixture = await createPersistedScheduleService({ kind: 'once', date: '2099-05-06', time: '09:00' });
    try {
      const before = await fixture.bytes();
      await expect(fixture.update({ runInWorktree: true, baseBranch: 'b'.repeat(201) }))
        .rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining('baseBranch is invalid: at most 200 characters, got 201') });
      expect(await fixture.bytes()).toBe(before);
      await fixture.update({ runInWorktree: true, baseBranch: 'b'.repeat(200) });
      expect((await fixture.read()).scheduledTasks[0].baseBranch).toBe('b'.repeat(200));
    } finally { await fixture.cleanup(); }
  });

  it('refuses a source branch with a space or control character as a client error', async () => {
    const fixture = await createPersistedScheduleService({ kind: 'once', date: '2099-05-06', time: '09:00' });
    try {
      const before = await fixture.bytes();
      for (const baseBranch of ['feature/with space', 'feature/tab\there']) {
        await expect(fixture.update({ runInWorktree: true, baseBranch }))
          .rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining('baseBranch is invalid: a branch name cannot contain spaces or control characters') });
      }
      expect(await fixture.bytes()).toBe(before);
    } finally { await fixture.cleanup(); }
  });

  it.each([
    ['kind', { kind: 'hourly' }, 'schedule.kind is invalid'],
    ['timezone', { kind: 'daily', times: ['09:00'], timezone: 'Mars/Base' }, 'schedule.timezone is invalid'],
    ['times entry', { kind: 'daily', times: ['9am'] }, 'schedule.times is invalid'],
    ['daily without times', { kind: 'daily', times: [] }, 'schedule.times is invalid'],
    ['weekly without times', { kind: 'weekly', weekdays: [1] }, 'schedule.times is invalid'],
    ['weekdays', { kind: 'weekly', times: ['09:00'], weekdays: [7] }, 'schedule.weekdays is invalid'],
    ['once date', { kind: 'once', date: '2099-13-40', time: '09:00' }, 'schedule.date is invalid'],
    ['once time', { kind: 'once', date: '2099-05-06', time: '25:00' }, 'schedule.time is invalid'],
  ])('refuses a bad schedule %s as a client error, not a server error', async (_name, schedule, message) => {
    const fixture = await createPersistedScheduleService({ kind: 'once', date: '2099-05-06', time: '09:00' });
    try {
      const before = await fixture.bytes();
      await expect(fixture.upsert('project-1', { ...fixture.task, schedule }))
        .rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining(message) });
      expect(await fixture.bytes()).toBe(before);
    } finally { await fixture.cleanup(); }
  });

  it('preserves bytes on an atomic write failure and recovers on the next update', async () => {
    const fixture = await createPersistedScheduleService({ kind: 'once', date: '2099-05-06', time: '09:00' });
    try {
      const before = await fixture.bytes();
      fixture.failWrite(true);
      await expect(fixture.update({ time: '13:45' })).rejects.toThrow('fixture atomic rename failed');
      expect(await fixture.bytes()).toBe(before);
      fixture.failWrite(false);
      await fixture.update({ time: '14:15' });
      expect((await fixture.read()).scheduledTasks[0].schedule.time).toBe('14:15');
    } finally { await fixture.cleanup(); }
  });

  it('reports post-save scheduler failure while retaining the committed patch', async () => {
    const fixture = await createPersistedScheduleService({ kind: 'once', date: '2099-05-06', time: '09:00' });
    try {
      fixture.failPostSaveSync();
      await expect(fixture.update({ time: '13:45' })).rejects.toThrow('fixture scheduler sync failed');
      expect((await fixture.read()).scheduledTasks[0].schedule.time).toBe('13:45');
      await fixture.update({ time: '14:15' });
      expect((await fixture.read()).scheduledTasks[0].schedule.time).toBe('14:15');
    } finally { await fixture.cleanup(); }
  });
});

describe('an agent\'s schedule save that waits before the project lock', () => {
  let fixture;
  beforeEach(async () => { fixture = await createPersistedScheduleService({ kind: 'daily', times: ['09:00'] }); });
  afterEach(() => fixture.cleanup());

  it.each([
    ['a paired hub', (f) => f.hub.update({ permissionAutoAccept: true })],
    ['this machine\'s agent', (f) => f.update({ permissionAutoAccept: true })],
  ])('refuses %s an edit of a task the person changed meanwhile, and keeps the person\'s edit', async (_caller, edit) => {
    fixture.meanwhile(async () => {
      const current = await fixture.stored();
      await fixture.config.upsertScheduledTask('project-1', { ...current, execution: { ...current.execution, prompt: 'The person rewrote this' } }, { origin: 'user' });
    });

    await expect(edit(fixture)).rejects.toMatchObject({ statusCode: 409 });
    const saved = await fixture.stored();
    expect(saved.execution).toMatchObject({ prompt: 'The person rewrote this' });
    expect(saved.execution).not.toHaveProperty('permissionAutoAccept');
  });

  it.each([
    ['a paired hub', (f) => f.hub.toggle(false)],
    ['this machine\'s agent', (f) => f.toggle(false)],
  ])('refuses %s a toggle of a task the person changed meanwhile, and keeps the person\'s edit', async (_caller, toggle) => {
    fixture.meanwhile(async () => {
      const current = await fixture.stored();
      await fixture.config.upsertScheduledTask('project-1', { ...current, execution: { ...current.execution, prompt: 'The person rewrote this' } }, { origin: 'user' });
    });

    await expect(toggle(fixture)).rejects.toMatchObject({ statusCode: 409 });
    expect(await fixture.stored()).toMatchObject({ enabled: false, execution: { prompt: 'The person rewrote this' } });
  });

  it('saves a paired hub\'s edit of a task that only ran meanwhile, and keeps that run', async () => {
    fixture.meanwhile(() => fixture.config.updateScheduledTaskState('project-1', fixture.task.id, { lastRunAt: 300, lastStatus: 'sent', lastSessionId: 'ses_new', nextRunAt: 400 }));

    await fixture.hub.update({ prompt: 'The hub\'s prompt' });
    expect(await fixture.stored()).toMatchObject({ execution: { prompt: 'The hub\'s prompt' }, state: { lastRunAt: 300, lastSessionId: 'ses_new' } });
  });

  it('answers not found for an edit of a task deleted meanwhile, instead of writing it back', async () => {
    fixture.meanwhile(() => fixture.config.deleteScheduledTask('project-1', fixture.task.id));

    await expect(fixture.hub.update({ prompt: 'Back again' })).rejects.toMatchObject({ statusCode: 404 });
    expect(await fixture.stored()).toBeUndefined();
  });

  it('refuses an edit of a task a repository loop took over meanwhile, so the loop gets none of it', async () => {
    const loop = {
      scope: 'project', filePath: '/repo/.agents/loops/keep.md', fingerprint: 'loop-fingerprint',
      definition: { name: fixture.task.name, enabled: true, schedule: { kind: 'cron', cron: '0 9 * * *', timezone: 'UTC' }, execution: { prompt: 'The loop\'s prompt', providerID: 'provider', modelID: 'model' } },
    };
    fixture.meanwhile(() => fixture.config.reconcileLoopTasks('project-1', [loop]));

    await expect(fixture.hub.update({ permissionAutoAccept: true })).rejects.toMatchObject({ statusCode: 409 });
    const adopted = await fixture.stored();
    expect(adopted).toMatchObject({ loopFile: loop.filePath, execution: { prompt: 'The loop\'s prompt' } });
    expect(adopted.execution).not.toHaveProperty('permissionAutoAccept');
  });

  describe.each([
    ['meanwhile', 'wait'],
    ['after the hub\'s access check and before it read the task', 'read'],
  ])('when account sync gives the task to another device %s', (_when, at) => {
    it.each([
      ['edit', (f) => f.hub.update({ prompt: 'Hub prompt' })],
      ['toggle on', (f) => f.hub.toggle(false)],
    ])('refuses a paired hub\'s %s and leaves the task to that device', async (_save, save) => {
      fixture.config.configureTaskSyncDevice('device_a');
      const fromDeviceB = {
        input: { name: fixture.task.name, schedule: fixture.task.schedule, execution: { ...fixture.task.execution, prompt: 'Device B changed this' } },
        runsOn: 'device_b', enabled: true,
      };
      fixture.meanwhile(() => fixture.config.importScheduledTask('project-1', fixture.task.id, fromDeviceB, () => true, () => true, () => true), at);

      await expect(save(fixture)).rejects.toMatchObject({ statusCode: 409 });
      expect(await fixture.stored()).toMatchObject({ runsOn: 'device_b', enabled: false, execution: { prompt: 'Device B changed this' } });
    });
  });

  it.each([
    ['a paired hub', (f) => f.hub.toggle(false)],
    ['this machine\'s agent', (f) => f.toggle(false)],
  ])('keeps a run that finished while %s turned the task on', async (_caller, toggle) => {
    fixture.meanwhile(() => fixture.config.updateScheduledTaskState('project-1', fixture.task.id, { lastRunAt: 300, lastStatus: 'sent', lastSessionId: 'ses_new', nextRunAt: 400 }));

    await toggle(fixture);
    expect(await fixture.stored()).toMatchObject({ enabled: true, state: { lastRunAt: 300, lastStatus: 'sent', lastSessionId: 'ses_new' } });
  });

  describe('a paired hub turning off a loop task', () => {
    const adoptApprovedLoop = async () => {
      const filePath = path.join(fixture.root, '.agents', 'loops', 'keep.md');
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, `---\nname: ${fixture.task.name}\nschedule: "0 9 * * *"\nenabled: true\nmodel: provider/model\n---\nThe loop's prompt.\n`);
      const definition = parseLoopDefinition(filePath);
      await fixture.config.setLoopApproval('project-1', filePath, loopFingerprint(definition));
      await fixture.config.reconcileLoopTasks('project-1', [{ scope: 'project', filePath, fingerprint: loopFingerprint(definition), definition }]);
      expect(await fixture.stored()).toMatchObject({ loopFile: filePath, enabled: true });
      return filePath;
    };

    it('turns the loop file off when nothing changes meanwhile', async () => {
      const filePath = await adoptApprovedLoop();

      await fixture.hub.toggle(true);
      expect(parseLoopDefinition(filePath)).toMatchObject({ enabled: false });
    });

    it('leaves the loop file on when the person turns the hub\'s agents off after its first check', async () => {
      const filePath = await adoptApprovedLoop();
      fixture.meanwhile(() => { fixture.switches.hubStanding = 'agents_off'; }, 'wait', 2);

      await expect(fixture.hub.toggle(true)).rejects.toMatchObject({ statusCode: 403, code: 'refused_by_policy' });
      expect(parseLoopDefinition(filePath)).toMatchObject({ enabled: true });
    });
  });

  describe('a paired hub\'s schedule.delete and schedule.run of a task bound to a session, while this machine checks the session', () => {
    const bind = () => fixture.config.upsertScheduledTask('project-1', { ...fixture.task, targetSessionId: 'ses_target' });
    const toAnotherDevice = (f) => f.config.importScheduledTask('project-1', f.task.id, { input: { name: f.task.name, schedule: f.task.schedule, execution: f.task.execution }, runsOn: 'device_b', enabled: true }, () => true, () => true, () => true);

    it('deletes and runs the task when nothing changes meanwhile', async () => {
      await bind();
      await expect(fixture.hub.run()).resolves.toMatchObject({ sessionId: 'ses_run' });
      expect(fixture.runNow).toHaveBeenCalledTimes(1);
      await expect(fixture.hub.remove()).resolves.toMatchObject({ deleted: true });
      expect(await fixture.stored()).toBeUndefined();
    });

    it('refuses the hub\'s schedule.run when account sync gives the task to another device during the hub\'s recheck, and runs nothing', async () => {
      fixture.config.configureTaskSyncDevice('device_a');
      await bind();
      fixture.meanwhile(() => toAnotherDevice(fixture), 'standing');

      await expect(fixture.hub.run()).rejects.toMatchObject({ statusCode: 409, message: 'This task belongs to another machine' });
      expect(fixture.runNow).not.toHaveBeenCalled();
    });

    describe.each([
      ['the person turns the agent scheduler tool off', (f) => { f.switches.agentScheduleToolEnabled = false; }, { statusCode: 403 }],
      ['the person turns this hub\'s agents off', (f) => { f.switches.hubStanding = 'agents_off'; }, { statusCode: 403, code: 'refused_by_policy' }],
      ['the person revokes this hub', (f) => { f.switches.hubStanding = 'revoked'; }, { statusCode: 403, message: 'Hub access was revoked on this computer' }],
      ['account sync gives the task to another device', (f) => toAnotherDevice(f), { statusCode: 409, message: 'This task belongs to another machine' }],
    ])('when %s meanwhile', (_change, change, refusal) => {
      beforeEach(async () => {
        fixture.config.configureTaskSyncDevice('device_a');
        await bind();
        fixture.meanwhile(() => change(fixture), 'session');
      });

      it('refuses the hub\'s schedule.delete and keeps the task', async () => {
        await expect(fixture.hub.remove()).rejects.toMatchObject(refusal);
        expect(await fixture.stored()).toBeDefined();
      });

      it('refuses the hub\'s schedule.run and runs nothing', async () => {
        await expect(fixture.hub.run()).rejects.toMatchObject(refusal);
        expect(fixture.runNow).not.toHaveBeenCalled();
      });
    });
  });

  describe.each([
    ['turns the agent scheduler tool off', (f) => { f.switches.agentScheduleToolEnabled = false; }, { statusCode: 403 }],
    ['turns this hub\'s agents off', (f) => { f.switches.hubStanding = 'agents_off'; }, { statusCode: 403, code: 'refused_by_policy' }],
    ['revokes this hub', (f) => { f.switches.hubStanding = 'revoked'; }, { statusCode: 403, message: 'Hub access was revoked on this computer' }],
  ])('when the person %s meanwhile', (_change, turnOff, refusal) => {
    it.each([
      ['schedule.create', (f) => f.hub.create({ name: 'From the hub', prompt: 'Hub prompt' })],
      ['schedule.update', (f) => f.hub.update({ prompt: 'Hub prompt' })],
      ['schedule.toggle', (f) => f.hub.toggle(false)],
    ])('refuses the hub\'s %s and writes nothing', async (_action, save) => {
      const before = await fixture.bytes();
      fixture.meanwhile(() => turnOff(fixture));

      await expect(save(fixture)).rejects.toMatchObject(refusal);
      expect(await fixture.bytes()).toBe(before);
    });
  });
});

// What session.list adds to a session outside In work while In work is on.
const NOT_IN_WORK = { inWork: false, doneSuggested: false };

const createService = (overrides = {}) => {
  const client = {
    session: {
      list: vi.fn(async () => ({ data: [] })),
      get: vi.fn(async ({ sessionID }) => ({ id: sessionID })),
      active: vi.fn(async () => ({})),
      inbox: { list: vi.fn(async () => []) },
    },
    message: {
      list: vi.fn(async () => ({ data: [] })),
    },
    // The catalog schedule.create/update validate a named model against.
    model: {
      list: vi.fn(async () => ({ data: [
        { providerID: 'provider', id: 'model' },
        { providerID: 'b', id: 'n' },
      ] })),
    },
  };
  const sessionService = {
    create: vi.fn(async () => ({ sessionId: 'ses_1', directory: '/repo', promptDispatched: false })),
    resolveDirectory: vi.fn(async ({ projectId }) => {
      if (projectId === 'project-1') return '/repo';
      throw new OpenChamberControlError('Project not found', 404);
    }),
    send: vi.fn(),
    fork: vi.fn(),
  };
  const scheduledTaskService = {
    status: vi.fn(async () => ({ enabledScheduledTasksCount: 0 })),
    resolveProjectID: vi.fn(async () => 'project-1'),
    resolveExecutionDirectory: vi.fn(async () => '/repo'),
    list: vi.fn(async () => []),
    upsert: vi.fn(),
    run: vi.fn(),
    remove: vi.fn(),
    setEnabled: vi.fn(),
  };
  const service = createOpenChamberControlService({
    readSettingsFromDiskMigrated: vi.fn(async () => ({
      projects: [{ id: 'project-1', path: '/repo', label: 'Repo' }],
      defaultModel: 'provider/model',
      favoriteModels: [],
      recentModels: [],
    })),
    sanitizeProjects: (projects) => projects,
    buildOpenCodeUrl: () => 'http://127.0.0.1:4096/',
    getOpenCodeAuthHeaders: () => ({ authorization: 'Basic test' }),
    waitForOpenCodeReady: vi.fn(),
    createClient: vi.fn(() => client),
    sessionService,
    scheduledTaskService,
    ...overrides,
  });
  return { service, client, sessionService, scheduledTaskService };
};

it('routes a check back to its lead or owner only on change', async () => {
  for (const kind of ['lead', 'parent', 'operator-child']) {
    const { service, scheduledTaskService } = createService({
      poolRuntime: { readCaller: async () => ({ metadata: { openchamber: kind === 'lead' ? { lead: { at: 1 } } : { kind, parentID: 'ses_parent' } } }) },
      dispatchResults: { pending: () => kind === 'parent' ? [{ parentSessionId: 'ses_me', follow: true }] : [] },
    });
    scheduledTaskService.upsert.mockImplementation(async (_project, task) => ({ task }));
    const create = input => service.execute('schedule.create', { name: 'CI', prompt: 'Tell me', daily: '09:00', ...input }, '/repo', { contextSessionId: 'ses_me' });
    expect((await create({ check: 'echo ok' })).task).toMatchObject({ targetSessionId: 'ses_me', execution: { checkOnChange: true } });
    for (const defaults of [{ runInWorktree: false }, { cleanupWorktree: true }, { runInWorktree: false, cleanupWorktree: true, baseBranch: '', permissionAutoAccept: false }]) {
      expect((await create({ check: 'echo ok', ...defaults })).task).toEqual((await create({ check: 'echo ok' })).task);
    }
    expect((await create({ check: 'echo ok', checkOnChange: false })).task.execution.checkOnChange).toBeFalsy();
    expect((await create({ model: 'p/m' })).task.targetSessionId).toBeUndefined();
  }
});

it('infers quota and batch and refuses an ambiguous stop', async () => {
  const execute = vi.fn(async (_owner, action, input) => action === 'watch.list' ? { subscriptions: [{ watchId: 'one' }, { watchId: 'two' }] } : input);
  const { service } = createService({ watchRuntime: { execute },
    readSettingsFromDiskMigrated: async () => ({ agentUsageToolEnabled: true }),
    loadQuota: async () => ({ listUsagePageProviders: () => [{ providerId: 'p' }], fetchQuotaForProvider: async () => ({ ok: true, usage: { windows: { day: {} } } }) }),
  });
  const run = (action, input) => service.execute(action, input, '/repo', { contextSessionId: 'ses_me' });
  expect(await run('watch.start', {})).toMatchObject({ mode: 'batch', minutes: 5 });
  expect(await run('watch.start', { providerId: 'p', reset: true })).toMatchObject({ mode: 'quota', window: 'day' });
  await expect(run('watch.stop', {})).rejects.toThrow(/one.*two.*all/);
  expect(await run('watch.stop', { all: true })).toEqual({});
});

describe('OpenChamber control service', () => {
  it('omits empty answer messages and forwards nonempty messages unchanged', async () => {
    const { service, client } = createService();
    client.session.list.mockResolvedValue({ data: [{ id: 'ses_1', location: { directory: '/repo' } }] });
    const reply = vi.fn(async () => {});
    const cancel = vi.fn(async () => {});
    client.permission = { reply };
    client.session.form = { cancel };
    for (const message of [undefined, null, '', ' Keep this spacing ']) {
      await service.answerPermission({ sessionID: 'ses_1', requestID: 'per_1', decision: 'reject', message });
      await service.answerForm({ sessionID: 'ses_1', formID: 'frm_1', answer: null, message });
    }
    expect(reply.mock.calls).toEqual([
      [{ sessionID: 'ses_1', requestID: 'per_1', decision: 'reject' }],
      [{ sessionID: 'ses_1', requestID: 'per_1', decision: 'reject' }],
      [{ sessionID: 'ses_1', requestID: 'per_1', decision: 'reject' }],
      [{ sessionID: 'ses_1', requestID: 'per_1', decision: 'reject', message: ' Keep this spacing ' }],
    ]);
    expect(cancel.mock.calls).toEqual([
      [{ sessionID: 'ses_1', formID: 'frm_1' }],
      [{ sessionID: 'ses_1', formID: 'frm_1' }],
      [{ sessionID: 'ses_1', formID: 'frm_1' }],
      [{ sessionID: 'ses_1', formID: 'frm_1', message: ' Keep this spacing ' }],
    ]);
    expect(reply.mock.calls[0][0]).not.toHaveProperty('message');
    expect(cancel.mock.calls[0][0]).not.toHaveProperty('message');
  });

  it('creates a target task with inherited selection and accepts retargeting on update', async () => {
    const { service, scheduledTaskService } = createService();
    scheduledTaskService.upsert.mockImplementation(async (_project, task) => ({ task }));
    const created = await service.execute('schedule.create', { name: 'Reuse', prompt: 'Continue', daily: '09:00', targetSessionId: 'ses_target' }, '/repo');
    expect(created.task).toMatchObject({ targetSessionId: 'ses_target', execution: { useDefaults: true } });
    scheduledTaskService.list.mockResolvedValue([{ ...created.task, id: 'task-1' }]);
    await service.execute('schedule.update', { taskId: 'task-1', targetSessionId: 'ses_second', agent: 'plan' }, '/repo');
    expect(scheduledTaskService.upsert.mock.calls[1][1]).toMatchObject({ targetSessionId: 'ses_second', execution: { agent: 'plan' } });
    expect(scheduledTaskService.upsert.mock.calls[1][1].execution.useDefaults).toBeUndefined();
  });
  it('serves project and model projections without an HTTP or CLI round trip', async () => {
    const { service } = createService();
    await expect(service.execute('projects.list')).resolves.toEqual({
      projects: [{ id: 'project-1', path: '/repo', label: 'Repo' }],
    });
    await expect(service.execute('models.list')).resolves.toEqual(expect.objectContaining({
      defaultModel: 'provider/model',
      favoriteModels: [],
    }));
  });

  it('searches the model catalog the way the picker shows it', async () => {
    const model = (providerID, id, released, family) => ({
      providerID, id, name: id, family, time: { released }, variants: [{ id: 'high' }], cost: [], status: 'active',
    });
    const { service, client } = createService({
      readSettingsFromDiskMigrated: vi.fn(async () => ({
        favoriteModels: [{ providerID: 'b', modelID: 'old' }],
        recentModels: [],
        hiddenModels: [{ providerID: 'a', modelID: 'secret' }],
      })),
    });
    client.model = { list: vi.fn(async () => ({ data: [
      model('a', 'new', 3, 'fam'), model('a', 'older', 2, 'fam'), model('a', 'secret', 4),
      model('b', 'old', 1, 'bfam'), model('b', 'newer', 5, 'bfam'),
    ] })) };
    client.plugin = { list: async () => ({ data: [{ state: { status: 'active' } }] }) };
    client.provider = { list: vi.fn(async () => ({ data: [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }] })) };

    const first = await service.execute('models.search', {}, '/repo');
    // The favorite leads, a hidden model never shows, older versions fold into their family.
    expect(first.models.map(({ id }) => id)).toEqual(['b/old', 'a/new', 'b/newer']);
    expect(first.models[0]).toMatchObject({ preference: 'favorite', provider: 'Beta', variants: ['high'] });
    expect(first.models[1].preference).toBeUndefined();
    expect(first.total).toBe(3);

    const all = await service.execute('models.search', { all: true, provider: 'alpha' }, '/repo');
    expect(all.models.map(({ id }) => id)).toEqual(['a/new', 'a/older']);

    const paged = await service.execute('models.search', { query: 'NEW', limit: 1 }, '/repo');
    expect(paged).toMatchObject({ models: [{ id: 'a/new' }], total: 2, next: 1 });
  });

  it('keeps every model released with the newest of its family', async () => {
    const model = (id, released) => ({ providerID: 'z', id, name: id, family: 'glm', time: { released }, variants: [], cost: [], status: 'active' });
    const { service, client } = createService({
      readSettingsFromDiskMigrated: vi.fn(async () => ({ favoriteModels: [], recentModels: [], hiddenModels: [] })),
    });
    client.model = { list: vi.fn(async () => ({ data: [model('glm-5.3-highspeed', 2), model('glm-5.2', 1), model('glm-5.3', 2)] })) };
    client.plugin = { list: async () => ({ data: [{ state: { status: 'active' } }] }) };
    client.provider = { list: vi.fn(async () => ({ data: [{ id: 'z', name: 'Zed' }] })) };

    const found = await service.execute('models.search', { query: 'glm' }, '/repo');
    expect(found.models.map(({ id }) => id).toSorted()).toEqual(['z/glm-5.3', 'z/glm-5.3-highspeed']);
    // An older version asked for by name still shows when nothing newer matches.
    const older = await service.execute('models.search', { query: 'glm-5.2' }, '/repo');
    expect(older.models.map(({ id }) => id)).toEqual(['z/glm-5.2']);
  });

  it('maps schedule creation into the shared scheduled-task service', async () => {
    const { service, scheduledTaskService } = createService();
    scheduledTaskService.upsert.mockResolvedValue({ task: { id: 'task-1' }, created: true });
    await expect(service.execute('schedule.create', {
      directory: '/repo',
      name: 'Daily',
      prompt: 'Run checks',
      model: 'provider/model',
      daily: ' 09:00 ',
      goal: true,
      goalTokenBudget: 5000,
      permissionAutoAccept: true,
    })).resolves.toEqual({ task: { id: 'task-1' }, created: true });
    expect(scheduledTaskService.resolveProjectID).toHaveBeenCalledWith({ projectId: undefined, directory: '/repo' });
    expect(scheduledTaskService.upsert).toHaveBeenCalledWith('project-1', expect.objectContaining({
      name: 'Daily',
      schedule: { kind: 'daily', times: ['09:00'] },
      execution: expect.objectContaining({ providerID: 'provider', modelID: 'model', goalEnabled: true, goalTokenBudget: 5000 }),
    }), {});
    const upsertedTask = scheduledTaskService.upsert.mock.calls[0][1];
    expect(upsertedTask.execution.permissionAutoAccept).toBe(true);
  });

  it('omits permissionAutoAccept when the schedule input does not set it', async () => {
    const { service, scheduledTaskService } = createService();
    scheduledTaskService.upsert.mockResolvedValue({ task: { id: 'task-2' }, created: true });
    await expect(service.execute('schedule.create', {
      directory: '/repo',
      name: 'Plain',
      prompt: 'Run checks',
      model: 'provider/model',
      daily: '09:00',
    })).resolves.toEqual({ task: { id: 'task-2' }, created: true });
    const upsertedTask = scheduledTaskService.upsert.mock.calls[0][1];
    expect('permissionAutoAccept' in upsertedTask.execution).toBe(false);
  });

  it('creates an isolated task and refuses isolation with an existing session', async () => {
    const { service, scheduledTaskService } = createService();
    scheduledTaskService.upsert.mockImplementation(async (_project, task) => ({ task }));

    const created = await service.execute('schedule.create', {
      name: 'Isolated', prompt: 'Run isolated', daily: '09:00', model: 'provider/model',
      runInWorktree: true, baseBranch: 'develop', cleanupWorktree: false,
    }, '/repo');
    expect(created.task).toMatchObject({ runInWorktree: true, baseBranch: 'develop', cleanupWorktree: false });

    await expect(service.execute('schedule.create', {
      name: 'Bad', prompt: 'x', daily: '09:00', model: 'provider/model', targetSessionId: 'ses_target', runInWorktree: true,
    }, '/repo')).rejects.toThrow('not compatible with an existing session');

    await expect(service.execute('schedule.create', {
      name: 'Bad', prompt: 'x', daily: '09:00', model: 'provider/model', targetSessionId: 'ses_target', baseBranch: 'main',
    }, '/repo')).rejects.toThrow('not compatible with an existing session');
  });

  it('updates isolation fields in place and clears the base branch on an empty value', async () => {
    const { service, scheduledTaskService } = createService();
    const existing = {
      id: 'task-1', name: 'Nightly', enabled: true,
      schedule: { kind: 'daily', times: ['09:00'], timezone: 'UTC' },
      execution: { prompt: 'Old', providerID: 'a', modelID: 'm' },
      state: { lastRunAt: 5, lastStatus: 'success' },
    };
    scheduledTaskService.list.mockResolvedValue([existing]);
    scheduledTaskService.upsert.mockImplementation(async (_project, task) => ({ task, created: false }));

    await service.execute('schedule.update', { taskId: 'task-1', runInWorktree: true, baseBranch: 'develop', cleanupWorktree: false }, '/repo');
    expect(scheduledTaskService.upsert.mock.calls[0][1]).toMatchObject({ runInWorktree: true, baseBranch: 'develop', cleanupWorktree: false });

    const isolated = { ...existing, runInWorktree: true, baseBranch: 'develop', cleanupWorktree: false };
    scheduledTaskService.list.mockResolvedValue([isolated]);
    await service.execute('schedule.update', { taskId: 'task-1', baseBranch: '' }, '/repo');
    const cleared = scheduledTaskService.upsert.mock.calls[1][1];
    // Only the named field changes: the store merges the untouched isolation choices.
    expect(cleared).not.toHaveProperty('runInWorktree');
    expect(cleared).not.toHaveProperty('cleanupWorktree');
    expect(cleared.baseBranch).toBeNull();

    scheduledTaskService.list.mockResolvedValue([{ ...existing, targetSessionId: 'ses_1' }]);
    await expect(service.execute('schedule.update', { taskId: 'task-1', baseBranch: 'main' }, '/repo'))
      .rejects.toThrow('not compatible with an existing session');
  });

  it.each([
    ['runInWorktree', 'true', 'runInWorktree must be a boolean'],
    ['runInWorktree', null, 'runInWorktree must be a boolean'],
    ['cleanupWorktree', 'false', 'cleanupWorktree must be a boolean'],
    ['cleanupWorktree', 0, 'cleanupWorktree must be a boolean'],
    ['baseBranch', 42, 'baseBranch must be a branch name'],
    ['baseBranch', '   ', 'baseBranch must be a branch name'],
  ])('refuses %s %j on create and update without writing', async (field, value, message) => {
    const { service, scheduledTaskService } = createService();
    const existing = {
      id: 'task-1', name: 'Nightly', enabled: true, baseBranch: 'develop', runInWorktree: true,
      schedule: { kind: 'daily', times: ['09:00'], timezone: 'UTC' },
      execution: { prompt: 'Old', providerID: 'a', modelID: 'm' },
    };
    scheduledTaskService.list.mockResolvedValue([existing]);

    await expect(service.execute('schedule.create', {
      name: 'Bad', prompt: 'x', daily: '09:00', model: 'provider/model', [field]: value,
    }, '/repo')).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining(message) });
    await expect(service.execute('schedule.update', { taskId: 'task-1', [field]: value }, '/repo'))
      .rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining(message) });

    expect(scheduledTaskService.upsert).not.toHaveBeenCalled();
  });

  it('keeps a stored base branch unless the update names it', async () => {
    const { service, scheduledTaskService } = createService();
    const existing = {
      id: 'task-1', name: 'Nightly', enabled: true, baseBranch: 'develop', runInWorktree: true,
      schedule: { kind: 'daily', times: ['09:00'], timezone: 'UTC' },
      execution: { prompt: 'Old', providerID: 'a', modelID: 'm' },
    };
    scheduledTaskService.list.mockResolvedValue([existing]);
    scheduledTaskService.upsert.mockImplementation(async (_project, task) => ({ task, created: false }));

    await service.execute('schedule.update', { taskId: 'task-1', prompt: 'New' }, '/repo');
    await service.execute('schedule.update', { taskId: 'task-1', baseBranch: null }, '/repo');
    await service.execute('schedule.update', { taskId: 'task-1', baseBranch: ' release ' }, '/repo');

    const [omitted, cleared, replaced] = scheduledTaskService.upsert.mock.calls.map(([, task]) => task);
    expect(omitted).not.toHaveProperty('baseBranch');
    expect(cleared.baseBranch).toBeNull();
    expect(replaced.baseBranch).toBe('release');
  });

  it('updates a scheduled task in place, changing only the named fields', async () => {
    const { service, scheduledTaskService } = createService();
    const existing = {
      id: 'task-1',
      name: 'Nightly',
      enabled: true,
      schedule: { kind: 'daily', times: ['09:00'], timezone: 'UTC' },
      execution: { prompt: 'Old', providerID: 'a', modelID: 'm', variant: 'high', agent: 'build' },
      state: { lastRunAt: 5, lastStatus: 'success' },
    };
    scheduledTaskService.list.mockResolvedValue([existing]);
    scheduledTaskService.upsert.mockImplementation(async (_project, task) => ({ task, created: false }));

    await service.execute('schedule.update', { taskId: 'task-1', prompt: 'New', model: 'b/n', cron: '0 * * * *' }, '/repo');
    const saved = scheduledTaskService.upsert.mock.calls[0][1];
    expect(saved).toEqual({
      id: 'task-1',
      name: 'Nightly',
      enabled: true,
      schedule: { kind: 'cron', cron: '0 * * * *', timezone: 'UTC' },
      execution: { prompt: 'New', providerID: 'b', modelID: 'n', agent: 'build' },
    });
    // No state in the patch: the stored run history is kept.
    expect(saved.state).toBeUndefined();

    await service.execute('schedule.update', { taskId: 'task-1', timezone: 'Europe/Kyiv', disabled: true }, '/repo');
    expect(scheduledTaskService.upsert.mock.calls[1][1]).toMatchObject({
      enabled: false,
      schedule: { kind: 'daily', times: ['09:00'], timezone: 'Europe/Kyiv' },
      execution: existing.execution,
    });
  });

  it('refuses to update a missing task or one driven by a loop file', async () => {
    const { service, scheduledTaskService } = createService();
    await expect(service.execute('schedule.update', { taskId: 'nope', prompt: 'x' }, '/repo')).rejects.toThrow('Scheduled task not found');
    scheduledTaskService.list.mockResolvedValue([{ id: 'loop:project:x', loopFile: '/repo/.agents/loops/x.md', name: 'x', execution: {}, schedule: {} }]);
    await expect(service.execute('schedule.update', { taskId: 'loop:project:x', prompt: 'x' }, '/repo')).rejects.toThrow('change that file instead');
  });

  it('does not combine an explicit schedule project with the tool context directory', async () => {
    const { service, scheduledTaskService } = createService();
    await service.execute('schedule.list', { projectId: ' project-1 ' }, '/current-session');
    expect(scheduledTaskService.resolveProjectID).toHaveBeenCalledWith({ projectId: 'project-1', directory: undefined });
  });

  it('includes scheduler status alongside listed tasks', async () => {
    const { service, scheduledTaskService } = createService();
    scheduledTaskService.list.mockResolvedValue([{ id: 'task-1' }]);
    await expect(service.execute('schedule.list', {}, '/repo')).resolves.toEqual({
      scheduler: { enabledScheduledTasksCount: 0 },
      tasks: [{ id: 'task-1' }],
    });
  });

  it('toggles a scheduled task through the required disabled boolean', async () => {
    const { service, scheduledTaskService } = createService();
    scheduledTaskService.setEnabled.mockResolvedValue({ id: 'task-1', enabled: false });
    await expect(service.execute('schedule.toggle', { taskId: 'task-1' }, '/repo')).rejects.toThrow('disabled is required for schedule.toggle');
    await expect(service.execute('schedule.toggle', { taskId: 'task-1', disabled: true }, '/repo')).resolves.toEqual({
      task: { id: 'task-1', enabled: false },
      enabled: false,
    });
    expect(scheduledTaskService.setEnabled).toHaveBeenCalledWith('project-1', 'task-1', false, {});
  });

  it('reports the enabled state that was saved, not the one requested', async () => {
    const { service, scheduledTaskService } = createService();
    scheduledTaskService.setEnabled.mockResolvedValue({ id: 'task-1', enabled: false });
    await expect(service.execute('schedule.toggle', { taskId: 'task-1', disabled: false }, '/repo')).resolves.toEqual({
      task: { id: 'task-1', enabled: false },
      enabled: false,
    });
  });

  it('returns an actionable taskId error before resolving schedule scope', async () => {
    const { service, scheduledTaskService } = createService();
    await expect(service.execute('schedule.run', {}, '/repo')).rejects.toThrow('taskId is required');
    expect(scheduledTaskService.resolveProjectID).not.toHaveBeenCalled();
    expect(scheduledTaskService.run).not.toHaveBeenCalled();
  });

  it('validates wait modifiers before creating a session', async () => {
    const { service, sessionService } = createService();
    await expect(service.execute('session.create', { directory: '/repo', timeout: 30 })).rejects.toThrow('timeout requires wait');
    expect(sessionService.create).not.toHaveBeenCalled();
  });

  it('uses the tool context directory for session actions', async () => {
    const { service, sessionService } = createService();
    await service.execute('session.create', { title: 'From tool' }, '/repo');
    expect(sessionService.create).toHaveBeenCalledWith({ directory: '/repo', title: 'From tool' });
  });

  it('names the calling session as the sender of the prompt it dispatches', async () => {
    const { service, sessionService } = createService();
    await service.execute('session.create', { title: 'Side task', prompt: 'Go' }, '/repo', { contextSessionId: 'ses_caller' });
    expect(sessionService.create).toHaveBeenCalledWith({ directory: '/repo', title: 'Side task', prompt: 'Go', promptedBySessionId: 'ses_caller' });

    sessionService.send.mockResolvedValue({ sessionId: 'ses_other', directory: '/repo', promptDispatched: true });
    await service.execute('session.send', { sessionId: 'ses_other', directory: '/repo', prompt: 'Go' }, '/repo', { contextSessionId: 'ses_caller' });
    expect(sessionService.send).toHaveBeenLastCalledWith('ses_other', { directory: '/repo', prompt: 'Go', promptedBySessionId: 'ses_caller' }, 'ses_caller');

    // A session prompting itself has nothing to link back to.
    await service.execute('session.send', { sessionId: 'ses_caller', directory: '/repo', prompt: 'Go' }, '/repo', { contextSessionId: 'ses_caller' });
    expect(sessionService.send).toHaveBeenLastCalledWith('ses_caller', { directory: '/repo', prompt: 'Go' }, 'ses_caller');
  });

  it('names the calling session\'s task, and says so when the server cannot', async () => {
    const setWorktreeTaskTitle = vi.fn(async (_directory, { title }) => ({ applied: true, title }));
    const { service, client } = createService({
      workNaming: {
        listWorktrees: async () => [{ path: '/repo' }, { path: '/wt/a' }],
        setWorktreeTaskTitle,
        updateMetadata: vi.fn(),
      },
    });
    client.session.get = vi.fn(async () => ({ id: 'ses_caller', title: 'x', location: { directory: '/wt/a' } }));
    await expect(service.execute('work.name', { title: 'Login fix' }, '/wt/a', { contextSessionId: 'ses_caller' }))
      .resolves.toEqual({ task: 'worktree', title: 'Login fix', named: true });
    expect(setWorktreeTaskTitle).toHaveBeenCalledWith('/wt/a', { title: 'Login fix', by: 'agent' });

    client.session.get = vi.fn(async () => ({ id: 'ses_caller', title: 'Original title', location: { directory: '/repo' } }));
    client.session.update = vi.fn();
    await expect(service.execute('work.name', { title: 'Agent replacement' }, '/repo', { contextSessionId: 'ses_caller' }))
      .resolves.toMatchObject({ named: false, title: 'Original title' });
    expect(client.session.update).not.toHaveBeenCalled();

    const { service: without } = createService();
    await expect(without.execute('work.name', { title: 'Login fix' }, '/repo', { contextSessionId: 'ses_caller' }))
      .rejects.toMatchObject({ statusCode: 503 });
  });

  it('hands a pull request number to session creation with the folder and branch names it may carry', async () => {
    const { service, sessionService } = createService();
    await service.execute('session.create', { pullRequest: 42 }, '/repo');
    await service.execute('session.create', { pullRequest: 42, worktree: ' review ', branch: 'review-42' }, '/repo');
    expect(sessionService.create.mock.calls).toEqual([
      [{ directory: '/repo', worktree: {}, pullRequest: 42 }],
      [{ directory: '/repo', worktree: { name: 'review', branchName: 'review-42' }, pullRequest: 42 }],
    ]);
  });

  it('refuses a pull request number on a send or fork, which would ignore it', async () => {
    const { service, sessionService } = createService();
    await expect(service.execute('session.send', { sessionId: 'ses_1', prompt: 'Go', pullRequest: 42 }, '/repo'))
      .rejects.toThrow('pullRequest applies only to session.create');
    expect(sessionService.send).not.toHaveBeenCalled();
  });

  it('passes existingBranch and setUpstream through on session.create and rejects it on send/fork', async () => {
    const { service, sessionService } = createService();
    await service.execute('session.create', {
      worktree: ' fix-x ',
      existingBranch: ' dre/fix/x ',
      setUpstream: true,
    }, '/repo');
    expect(sessionService.create.mock.calls).toEqual([
      [{ directory: '/repo', worktree: { name: 'fix-x', existingBranch: 'dre/fix/x' }, setUpstream: true }],
    ]);

    await expect(service.execute('session.create', { existingBranch: ' dre/fix/x ' }, '/repo'))
      .rejects.toMatchObject({ statusCode: 400, message: 'existingBranch needs worktree: pass the folder name for the worktree that checks the branch out' });
    for (const existingBranch of ['  ', 42, null]) {
      await expect(service.execute('session.create', { worktree: 'fix-x', existingBranch }, '/repo'))
        .rejects.toMatchObject({ statusCode: 400, message: 'existingBranch must be a non-empty branch name' });
    }
    expect(sessionService.create).toHaveBeenCalledTimes(1);

    await expect(service.execute('session.send', { sessionId: 'ses_1', prompt: 'Go', existingBranch: 'dre/fix/x' }, '/repo'))
      .rejects.toThrow('existingBranch applies only to session.create or session.moveToWorktree');
    await expect(service.execute('session.fork', { sessionId: 'ses_1', existingBranch: 'dre/fix/x' }, '/repo'))
      .rejects.toThrow('existingBranch applies only to session.create or session.moveToWorktree');
    expect(sessionService.send).not.toHaveBeenCalled();
    expect(sessionService.fork).not.toHaveBeenCalled();
  });

  it.each([
    ['session.send', 'send'],
    ['session.fork', 'fork'],
  ])('delegates %s directly to the session service', async (action, method) => {
    const { service, sessionService } = createService();
    sessionService[method].mockResolvedValue({ sessionId: 'ses_1', directory: '/repo' });

    await service.execute(action, { sessionId: 'ses_1', directory: '/repo', prompt: 'Continue' });

    expect(sessionService[method]).toHaveBeenCalledWith('ses_1', { directory: '/repo', prompt: 'Continue' });
  });

  it('resolves the target session directory from the global session list when send omits it', async () => {
    const { service, sessionService, client } = createService();
    client.session.list.mockResolvedValue({
      data: [
        { id: 'ses_other', location: { directory: '/repo/worktrees/other' } },
        { id: 'ses_target', location: { directory: '/repo/worktrees/target' } },
      ],
    });
    sessionService.send.mockResolvedValue({ sessionId: 'ses_target', directory: '/repo/worktrees/target', promptDispatched: true });

    await service.execute('session.send', { sessionId: 'ses_target', prompt: 'Continue' }, '/repo');

    expect(sessionService.send).toHaveBeenCalledWith('ses_target', { directory: '/repo/worktrees/target', prompt: 'Continue' });
  });

  it('moves the calling session into a worktree from the directory the call came from', async () => {
    const moveToWorktree = vi.fn(async () => ({ sessionId: 'ses_me', directory: '/repo/worktrees/fix' }));
    const { service } = createService({ sessionService: { moveToWorktree } });

    const result = await service.execute('session.moveToWorktree', { worktree: ' fix ', branch: 'iuliia/fix' }, '/repo', { contextSessionId: 'ses_me' });

    expect(result).toEqual({ sessionId: 'ses_me', directory: '/repo/worktrees/fix' });
    expect(moveToWorktree).toHaveBeenCalledWith('ses_me', {
      directory: '/repo',
      worktree: { name: 'fix', branchName: 'iuliia/fix' },
    });
  });

  it('passes a branch that already exists through to the move', async () => {
    const moveToWorktree = vi.fn(async () => ({}));
    const { service } = createService({ sessionService: { moveToWorktree } });

    await service.execute('session.moveToWorktree', { worktree: 'review', existingBranch: ' origin/review ' }, '/repo', { contextSessionId: 'ses_me' });

    expect(moveToWorktree).toHaveBeenCalledWith('ses_me', {
      directory: '/repo',
      worktree: { name: 'review', existingBranch: 'origin/review' },
    });
  });

  it('passes the files to carry through to the move', async () => {
    const moveToWorktree = vi.fn(async () => ({}));
    const { service } = createService({ sessionService: { moveToWorktree } });

    await service.execute('session.moveToWorktree', { worktree: 'fix', carry: ['src/a.ts'] }, '/repo', { contextSessionId: 'ses_me' });

    expect(moveToWorktree).toHaveBeenCalledWith('ses_me', {
      directory: '/repo',
      worktree: { name: 'fix' },
      carry: ['src/a.ts'],
    });
  });

  it('moves a named session from where that session lives', async () => {
    const moveToWorktree = vi.fn(async () => ({}));
    const { service, client } = createService({ sessionService: { moveToWorktree } });
    client.session.list.mockResolvedValue({ data: [{ id: 'ses_other', location: { directory: '/repo/worktrees/other' } }] });

    // A directory of the caller's choosing is ignored: the changes come from where the session lives.
    await service.execute('session.moveToWorktree', { sessionId: 'ses_other', worktree: 'fix', startRef: 'develop', directory: '/elsewhere' }, '/repo', { contextSessionId: 'ses_me' });
    await expect(service.execute('session.moveToWorktree', { worktree: 'fix' }, '/repo')).rejects.toThrow('sessionId is required');

    expect(moveToWorktree).toHaveBeenCalledWith('ses_other', {
      directory: '/repo/worktrees/other',
      worktree: { name: 'fix', startRef: 'develop' },
    });
    expect(moveToWorktree).toHaveBeenCalledTimes(1);
  });

  it('finds the target session directory on a later session.list page', async () => {
    const { service, client } = createService();
    client.session.list
      .mockResolvedValueOnce({ data: [{ id: 'ses_early', location: { directory: '/repo' } }], cursor: { next: 'page-2' } })
      .mockResolvedValueOnce({ data: [{ id: 'ses_target', location: { directory: '/repo/worktrees/target' } }], cursor: { next: null } });

    await expect(service.resolveSessionDirectory('ses_target')).resolves.toBe('/repo/worktrees/target');
    expect(client.session.list).toHaveBeenNthCalledWith(2, { cursor: 'page-2' });
    expect(client.session.list).toHaveBeenCalledTimes(2);
  });

  it('prefers the session by-id location over a stale copy in the global list', async () => {
    const { service, client } = createService();
    client.session.get.mockResolvedValue({ id: 'ses_target', location: { directory: '/repo/real' } });
    client.session.list.mockResolvedValue({
      data: [{ id: 'ses_target', location: { directory: '/repo/stale' } }],
    });

    await expect(service.resolveSessionDirectory('ses_target')).resolves.toBe('/repo/real');
    expect(client.session.list).not.toHaveBeenCalled();
  });

  it('keeps paging session.list until the requested limit is satisfied', async () => {
    const { service, client } = createService();
    client.session.list
      .mockResolvedValueOnce({ data: [{ id: 'ses_1', location: { directory: '/repo' }, time: {} }], cursor: { next: 'page-2' } })
      .mockResolvedValueOnce({ data: [{ id: 'ses_2', location: { directory: '/other' }, time: {} }], cursor: { next: null } });

    await expect(service.execute('session.list', { limit: 2 })).resolves.toEqual({
      sessions: [
        { id: 'ses_1', directory: '/repo', ...NOT_IN_WORK },
        { id: 'ses_2', directory: '/other', ...NOT_IN_WORK },
      ],
      limit: 2,
      directory: null,
      archived: 'excluded', cursor: null,
    });
    expect(client.session.list).toHaveBeenNthCalledWith(2, { parentID: null, cursor: 'page-2' });
  });

  it('stops paging the session list when a cursor repeats', async () => {
    const { service, client } = createService();
    client.session.list.mockResolvedValue({
      data: [{ id: 'ses_1', location: { directory: '/repo' }, time: {} }],
      cursor: { next: 'loop' },
    });

    const { sessions } = await service.execute('session.list', { limit: 10 });

    expect(sessions).toEqual([{ id: 'ses_1', directory: '/repo', ...NOT_IN_WORK }]);
    expect(client.session.list).toHaveBeenCalledTimes(2);
  });

  it('falls back to the context directory when the session is not in the global list', async () => {
    const { service, sessionService } = createService();
    sessionService.send.mockResolvedValue({ sessionId: 'ses_unknown', directory: '/repo', promptDispatched: true });

    await service.execute('session.send', { sessionId: 'ses_unknown', prompt: 'Continue' }, '/repo');

    expect(sessionService.send).toHaveBeenCalledWith('ses_unknown', { directory: '/repo', prompt: 'Continue' });
  });

  it('waits past initial idle until a completed assistant result appears', async () => {
    let timestamp = 1000;
    const { service, client, sessionService } = createService({
      now: () => timestamp,
      sleep: async (duration) => { timestamp += duration; },
    });
    sessionService.create.mockResolvedValue({
      sessionId: 'ses_1',
      directory: '/repo',
      promptDispatched: true,
      baselineAssistantMessageId: 'msg_old',
    });
    client.session.active.mockResolvedValue({});
    client.message.list
      .mockResolvedValueOnce({ data: [{ id: 'msg_old', type: 'assistant', time: { completed: 900 }, content: [{ type: 'text', text: 'old' }] }] })
      .mockResolvedValueOnce({ data: [{ id: 'msg_new', type: 'assistant', time: { completed: 1500 }, content: [{ type: 'text', text: 'done' }] }] })
      .mockResolvedValueOnce({ data: [{ id: 'msg_new', type: 'assistant', time: { completed: 1500 }, content: [{ type: 'text', text: 'done' }] }] });

    await expect(service.execute('session.create', {
      directory: '/repo',
      prompt: 'work',
      wait: true,
      lastAssistant: true,
      timeout: 2,
    })).resolves.toEqual(expect.objectContaining({
      sessionStatus: { type: 'idle' },
      lastAssistantMessage: expect.objectContaining({ id: 'msg_new', text: 'done' }),
    }));
    expect(client.session.active).toHaveBeenCalledTimes(2);
  });

  it('filters archived sessions, with the archive file over OpenCode, and adds global statuses', async () => {
    const entries = { ses_archived: 100, ses_restored: null };
    const { service, client } = createService({
      // Async like the real store (`openchamber-sessions/archive-store.js`).
      archiveStore: { entry: async (id) => entries[id] },
    });
    client.session.list.mockResolvedValue({ data: [
      { id: 'ses_active', location: { directory: '/repo' }, time: {} },
      { id: 'ses_archived', location: { directory: '/repo' }, time: {} },
      { id: 'ses_upstream', location: { directory: '/repo' }, time: { archived: 50 } },
      { id: 'ses_restored', location: { directory: '/repo' }, time: { archived: 70 } },
      { id: 'ses_other', location: { directory: '/other' }, time: {} },
    ] });
    client.session.active.mockResolvedValue({ ses_active: { type: 'running' } });

    await expect(service.execute('session.list', { limit: 10, withStatus: true })).resolves.toEqual({
      sessions: [
        { id: 'ses_active', directory: '/repo', ...NOT_IN_WORK, status: { type: 'busy' } },
        { id: 'ses_restored', directory: '/repo', ...NOT_IN_WORK, status: { type: 'idle' } },
        { id: 'ses_other', directory: '/other', ...NOT_IN_WORK, status: { type: 'idle' } },
      ],
      limit: 10,
      directory: null,
      archived: 'excluded', cursor: null,
    });
  });

  it('reports unknown status when the active-session read fails', async () => {
    const { service, client } = createService();
    client.session.list.mockResolvedValue({ data: [{ id: 'ses_active', location: { directory: '/repo' }, time: {} }] });
    client.session.active.mockRejectedValue(new Error('unavailable'));

    await expect(service.execute('session.list', { limit: 10, withStatus: true })).resolves.toEqual({
      sessions: [{ id: 'ses_active', directory: '/repo', ...NOT_IN_WORK, status: { type: 'unknown' } }],
      limit: 10,
      directory: null,
      archived: 'excluded', cursor: null,
    });
  });

  it('scopes session reads to an explicit project instead of the tool context directory', async () => {
    const { service, client, sessionService } = createService();
    client.session.list.mockResolvedValue({ data: [{ id: 'ses_repo', location: { directory: '/repo' }, time: {} }] });

    await expect(service.execute('session.list', { projectId: ' project-1 ' }, '/current-session')).resolves.toEqual(
      expect.objectContaining({ directory: '/repo', sessions: [{ id: 'ses_repo', directory: '/repo', ...NOT_IN_WORK }] }),
    );
    expect(sessionService.resolveDirectory).toHaveBeenCalledWith({ projectId: 'project-1' });
    expect(client.session.list).toHaveBeenCalledWith({ directory: '/repo', parentID: null });

    await expect(service.execute('session.status', { projectId: 'project-1', sessionId: 'ses_repo' }, '/current-session'))
      .resolves.toEqual({ sessionId: 'ses_repo', directory: '/repo', sessionStatus: { type: 'idle' } });
  });

  it('reads an unscoped session where it lives instead of the tool context directory', async () => {
    const { service, client } = createService();
    client.session.get.mockResolvedValue({ id: 'ses_moved', location: { directory: '/repo/worktrees/moved' } });

    await expect(service.execute('session.status', { sessionId: 'ses_moved' }, '/current-session'))
      .resolves.toEqual({ sessionId: 'ses_moved', directory: '/repo/worktrees/moved', sessionStatus: { type: 'idle' } });
    await expect(service.execute('session.messages', { sessionId: 'ses_moved' }, '/current-session'))
      .resolves.toMatchObject({ directory: '/repo/worktrees/moved' });
  });

  it('rejects an unknown project instead of reading another directory', async () => {
    const { service, client } = createService();
    await expect(service.execute('session.list', { projectId: 'missing' }, '/current-session'))
      .rejects.toMatchObject({ statusCode: 404, message: 'Project not found' });
    await expect(service.execute('session.list', { projectId: 'missing' }))
      .rejects.toMatchObject({ statusCode: 404 });
    await expect(service.execute('session.messages', { projectId: 'missing', sessionId: 'ses_1' }, '/current-session'))
      .rejects.toMatchObject({ statusCode: 404 });
    expect(client.session.list).not.toHaveBeenCalled();
    expect(client.message.list).not.toHaveBeenCalled();
  });

  describe('a session that cannot be read', () => {
    const tagged = (tag, message) => Object.assign(new Error(message), { _tag: tag });
    const reads = [
      ['session.status', {}],
      ['session.messages', {}],
      ['session.messages', { wait: true }],
    ];

    it.each(reads)('%s %j reports an unknown id as not found', async (action, extra) => {
      const { service, client } = createService();
      client.session.get.mockRejectedValue(tagged('SessionNotFoundError', 'Session not found'));
      await expect(service.execute(action, { sessionId: 'ses_missing', directory: '/repo', ...extra }))
        .rejects.toMatchObject({ statusCode: 404, message: 'Session not found: ses_missing' });
      expect(client.session.active).not.toHaveBeenCalled();
    });

    it('reports an id OpenCode refuses as malformed as not found', async () => {
      const { service, client } = createService();
      client.session.get.mockRejectedValue(tagged('InvalidRequestError', 'Expected a string starting with "ses"'));
      await expect(service.execute('session.status', { sessionId: 'abc', directory: '/repo' }))
        .rejects.toMatchObject({ statusCode: 404, message: 'Session not found: abc' });
    });

    it('confirms deletion to a hub even when the deleted session no longer supplies a directory', async () => {
      const { service, client } = createService();
      client.session.get.mockRejectedValue(tagged('SessionNotFoundError', 'gone'));
      client.session.list.mockResolvedValue({ data: [] });
      await expect(service.execute('session.status', { sessionId: 'ses_deleted' }, undefined, {
        hubCaller: { hub: 'hub-id', hubLabel: 'Laptop' },
      })).rejects.toMatchObject({ statusCode: 404, code: 'session_not_found' });
    });

    it.each(reads)('%s %j keeps a failed lookup apart from not found', async (action, extra) => {
      const { service, client } = createService();
      client.session.get.mockRejectedValue(new Error('connection refused'));
      await expect(service.execute(action, { sessionId: 'ses_1', directory: '/repo', ...extra }))
        .rejects.toMatchObject({ statusCode: 503, message: 'Could not check whether session ses_1 exists: connection refused' });
      expect(client.session.active).not.toHaveBeenCalled();
    });
  });

  describe('a session waiting for the user', () => {
    const pendingFor = (sessionID) => () => ({ [sessionID]: { permissions: [], forms: [], pages: [{ id: 'call_1' }] } });

    it('reports waiting while the session runs with an open request', async () => {
      const { service, client } = createService({ readPendingRequests: pendingFor('ses_1') });
      client.session.active.mockResolvedValue({ ses_1: { type: 'running' }, ses_2: { type: 'running' } });
      client.session.list.mockResolvedValue({ data: [{ id: 'ses_1', time: {} }, { id: 'ses_2', time: {} }, { id: 'ses_3', time: {} }] });

      await expect(service.execute('session.status', { sessionId: 'ses_1', directory: '/repo' }))
        .resolves.toMatchObject({ sessionStatus: { type: 'waiting' } });
      await expect(service.execute('session.status', { sessionId: 'ses_2', directory: '/repo' }))
        .resolves.toMatchObject({ sessionStatus: { type: 'busy' } });
      await expect(service.execute('session.messages', { sessionId: 'ses_1', directory: '/repo' }))
        .resolves.toMatchObject({ sessionStatus: { type: 'waiting' } });
      const listed = await service.execute('session.list', { directory: '/repo', withStatus: true });
      expect(listed.sessions.map((session) => session.status.type)).toEqual(['waiting', 'busy', 'idle']);
    });

    it('reads idle when a request outlived its stopped turn', async () => {
      const { service } = createService({ readPendingRequests: pendingFor('ses_1') });
      await expect(service.execute('session.status', { sessionId: 'ses_1', directory: '/repo' }))
        .resolves.toMatchObject({ sessionStatus: { type: 'idle' } });
    });

    it('ends a wait at once with waiting', async () => {
      const sleep = vi.fn(async () => {});
      const { service, client, sessionService } = createService({ readPendingRequests: pendingFor('ses_1'), sleep });
      client.session.active.mockResolvedValue({ ses_1: { type: 'running' } });
      await expect(service.execute('session.messages', { sessionId: 'ses_1', directory: '/repo', wait: true }))
        .resolves.toMatchObject({ sessionStatus: { type: 'waiting' } });
      sessionService.create.mockResolvedValue({ sessionId: 'ses_1', directory: '/repo', promptDispatched: true });
      await expect(service.execute('session.create', { directory: '/repo', prompt: 'x', wait: true }))
        .resolves.toMatchObject({ sessionStatus: { type: 'waiting' } });
      expect(sleep).not.toHaveBeenCalled();
    });

    const asking = () => ({ ses_1: {
      pages: [{ id: 'call_1', sessionID: 'ses_1', title: 'How should I resolve the conflict?' }],
      forms: [{ id: 'frm_1', sessionID: 'ses_1', title: 'Questions', fields: [
        { key: 'q0', type: 'string', title: 'Rebase', description: 'Rebase onto main, or merge main in?' },
        { key: 'q1', type: 'string', title: 'Reviewer' },
        { key: 'token', type: 'string', title: 'Token', hidden: true },
      ] }],
      permissions: [
        { id: 'per_1', sessionID: 'ses_1', directory: '/repo', action: 'shell', resources: ['git push --force-with-lease'] },
        { id: 'per_2', sessionID: 'ses_1', directory: '/repo', action: 'read', resources: ['/repo/README.md'] },
      ],
    } });
    const asked = {
      page: { kind: 'page', title: 'How should I resolve the conflict?' },
      form: { kind: 'form', title: 'Questions', questions: ['Rebase onto main, or merge main in?', 'Reviewer'] },
      permission: { kind: 'permission', action: 'shell', resources: ['git push --force-with-lease'] },
      read: { kind: 'permission', action: 'read', resources: ['/repo/README.md'] },
    };

    it('says what a waiting session waits on', async () => {
      const { service, client } = createService({ readPendingRequests: asking });
      client.session.active.mockResolvedValue({ ses_1: { type: 'running' } });
      client.session.list.mockResolvedValue({ data: [{ id: 'ses_1', time: {} }] });
      const waiting = { type: 'waiting', waitingOn: [asked.page, asked.form, asked.permission, asked.read] };

      await expect(service.execute('session.status', { sessionId: 'ses_1', directory: '/repo' }))
        .resolves.toEqual({ sessionId: 'ses_1', directory: '/repo', sessionStatus: waiting });
      await expect(service.execute('session.messages', { sessionId: 'ses_1', directory: '/repo' }))
        .resolves.toMatchObject({ sessionStatus: waiting });
      const listed = await service.execute('session.list', { directory: '/repo', withStatus: true });
      expect(listed.sessions[0].status).toEqual(waiting);
    });

    it('tells a sender what its prompt waits behind', async () => {
      const { service, client, sessionService } = createService({ readPendingRequests: asking });
      client.session.active.mockResolvedValue({ ses_1: { type: 'running' } });
      const sent = (dispatch, options) => {
        sessionService.send.mockResolvedValue({ sessionId: 'ses_1', directory: '/repo', promptDispatched: true, dispatchedAsCommand: false, ...dispatch });
        return service.execute('session.send', { sessionId: 'ses_1', directory: '/repo', prompt: 'Rebase it' }, '/repo', options);
      };
      const agent = { contextSessionId: 'ses_caller' };

      const fromAgent = await sent({}, agent);
      expect(fromAgent).toMatchObject({ promptDispatched: true, waitingOn: [asked.page, asked.form, asked.permission, asked.read] });
      expect(fromAgent.note).toContain('waitingOn');
      // Any other prompt ends a page's wait, and so does an agent's slash command, which OpenCode takes as the user's.
      expect((await sent({})).waitingOn).toEqual([asked.form, asked.permission, asked.read]);
      expect((await sent({ dispatchedAsCommand: true }, agent)).waitingOn).toEqual([asked.form, asked.permission, asked.read]);
      expect(await sent({ promptDispatched: false, promptError: 'no queued message' }, agent)).not.toHaveProperty('waitingOn');
    });

    it('lists a request that opened while the prompt went out, without saying the agent read it', async () => {
      let pending = {};
      const { service, client, sessionService } = createService({ readPendingRequests: () => pending });
      client.session.active.mockResolvedValue({ ses_1: { type: 'running' } });
      sessionService.send.mockImplementation(async () => {
        pending = { ses_1: { pages: [], permissions: [], forms: asking().ses_1.forms } };
        return { sessionId: 'ses_1', directory: '/repo', promptDispatched: true, dispatchedAsCommand: false };
      });

      const result = await service.execute('session.send', { sessionId: 'ses_1', directory: '/repo', prompt: 'Rebase it' }, '/repo', { contextSessionId: 'ses_caller' });
      expect(result).toMatchObject({ promptDispatched: true, waitingOn: [asked.form] });
      expect(result.note).toContain('may not read it');
      expect(result.note).not.toMatch(/delivered|has read/);
    });

    it('leaves out a request the user answered while the prompt went out', async () => {
      let pending = asking();
      const { service, client, sessionService } = createService({ readPendingRequests: () => pending });
      client.session.active.mockResolvedValue({ ses_1: { type: 'running' } });
      sessionService.send.mockImplementation(async () => {
        pending = { ses_1: { ...asking().ses_1, forms: [] } };
        return { sessionId: 'ses_1', directory: '/repo', promptDispatched: true, dispatchedAsCommand: false };
      });

      const result = await service.execute('session.send', { sessionId: 'ses_1', directory: '/repo', prompt: 'Rebase it' }, '/repo', { contextSessionId: 'ses_caller' });
      expect(result.waitingOn).toEqual([asked.page, asked.permission, asked.read]);
    });

    it('leaves out a request a later turn opened in a session that was idle', async () => {
      let pending = {};
      const { service, sessionService } = createService({ readPendingRequests: () => pending });
      sessionService.send.mockImplementation(async () => {
        pending = asking();
        return { sessionId: 'ses_1', directory: '/repo', promptDispatched: true, dispatchedAsCommand: false };
      });

      const result = await service.execute('session.send', { sessionId: 'ses_1', directory: '/repo', prompt: 'Rebase it' }, '/repo', { contextSessionId: 'ses_caller' });
      expect(result).not.toHaveProperty('waitingOn');
      expect(result).not.toHaveProperty('note');
    });

    it('sends once and says the waiting state is unknown when the status read fails', async () => {
      const { service, client, sessionService } = createService({ readPendingRequests: asking });
      client.session.active.mockRejectedValue(new Error('connection refused'));
      sessionService.send.mockResolvedValue({ sessionId: 'ses_1', directory: '/repo', promptDispatched: true, dispatchedAsCommand: false });
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const result = await service.execute('session.send', { sessionId: 'ses_1', directory: '/repo', prompt: 'Rebase it' }, '/repo', { contextSessionId: 'ses_caller' });
      expect(sessionService.send).toHaveBeenCalledTimes(1);
      expect(result).toMatchObject({ promptDispatched: true, waitingOnUnknown: true });
      expect(result).not.toHaveProperty('waitingOn');
      expect(result.note).toContain('could not be read');
      warn.mockRestore();
    });

    it('says the waiting state is unknown when the status read fails and this server knows of no request', async () => {
      const { service, client, sessionService } = createService({ readPendingRequests: () => ({}) });
      client.session.active.mockRejectedValue(new Error('connection refused'));
      sessionService.send.mockResolvedValue({ sessionId: 'ses_1', directory: '/repo', promptDispatched: true, dispatchedAsCommand: false });
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const result = await service.execute('session.send', { sessionId: 'ses_1', directory: '/repo', prompt: 'Rebase it' }, '/repo', { contextSessionId: 'ses_caller' });
      expect(sessionService.send).toHaveBeenCalledTimes(1);
      expect(result).toMatchObject({ promptDispatched: true, waitingOnUnknown: true });
      expect(result).not.toHaveProperty('waitingOn');
      expect(result.note).toContain('could not be read');
      warn.mockRestore();
    });

    it('says nothing about a prompt that no request holds', async () => {
      const { service, client, sessionService } = createService({ readPendingRequests: pendingFor('ses_1') });
      sessionService.send.mockResolvedValue({ sessionId: 'ses_1', directory: '/repo', promptDispatched: true });
      sessionService.fork.mockResolvedValue({ sessionId: 'ses_fork', directory: '/repo', promptDispatched: true });
      const input = { sessionId: 'ses_1', directory: '/repo', prompt: 'Go' };
      const agent = { contextSessionId: 'ses_caller' };

      // A request left from a stopped turn holds nothing: the prompt starts a new one.
      const toIdle = await service.execute('session.send', input, '/repo', agent);
      expect(toIdle).not.toHaveProperty('waitingOn');
      expect(toIdle).not.toHaveProperty('note');
      client.session.active.mockResolvedValue({ ses_1: { type: 'running' } });
      // A fork's prompt goes to a new session.
      expect(await service.execute('session.fork', input, '/repo', agent)).not.toHaveProperty('waitingOn');
      const nobodyAsks = createService();
      nobodyAsks.sessionService.send.mockResolvedValue({ sessionId: 'ses_1', directory: '/repo', promptDispatched: true });
      nobodyAsks.client.session.active.mockResolvedValue({ ses_1: { type: 'running' } });
      const unheld = await nobodyAsks.service.execute('session.send', input, '/repo', agent);
      expect(unheld).not.toHaveProperty('waitingOn');
      expect(unheld).not.toHaveProperty('note');
    });
  });

  it('asks for sessionId before looking up the project', async () => {
    const { service, sessionService } = createService();
    await expect(service.execute('session.status', { projectId: 'missing' }, '/current-session'))
      .rejects.toMatchObject({ statusCode: 400, message: 'sessionId is required' });
    expect(sessionService.resolveDirectory).not.toHaveBeenCalled();
  });

  it('rejects any session action scoped by both projectId and directory', async () => {
    const { service, client, sessionService } = createService();
    for (const action of ['session.list', 'session.status', 'session.create', 'session.send', 'session.fork']) {
      await expect(service.execute(action, { projectId: 'project-1', directory: '/other', sessionId: 'ses_1', prompt: 'hi' }))
        .rejects.toMatchObject({ statusCode: 400, message: 'Provide only one of projectId or directory' });
    }
    expect(client.session.list).not.toHaveBeenCalled();
    expect(sessionService.create).not.toHaveBeenCalled();
    expect(sessionService.send).not.toHaveBeenCalled();
    expect(sessionService.fork).not.toHaveBeenCalled();
  });

  describe('In work', () => {
    const open = (extra = {}) => ({ openchamber: { work: { state: 'open', openedAt: 1, openedBy: 'auto', ...extra } } });
    const session = (id, fields = {}) => ({ id, title: id, location: { directory: '/repo' }, time: { updated: 10, idle: 50 }, ...fields });
    const withSettings = (settings) => ({ readSettingsFromDiskMigrated: vi.fn(async () => settings) });

    it('lists what the sidebar block shows, across every project and page', async () => {
      const { service, client } = createService({
        chatRoots: ['/chats'],
        archiveStore: { entry: async (id) => (id === 'archived' ? 100 : undefined) },
      });
      client.session.list
        .mockResolvedValueOnce({ data: [
          session('working', { metadata: open() }),
          session('hinted', { metadata: open({ suggestDoneAt: 60 }) }),
          session('stale-hint', { metadata: open({ suggestDoneAt: 40 }) }),
          session('closed', { metadata: { openchamber: { work: { state: 'done', doneAt: 5 } } } }),
        ], cursor: { next: 'page-2' } })
        .mockResolvedValueOnce({ data: [
          session('child', { parentID: 'working', metadata: open() }),
          session('archived', { metadata: open() }),
          session('chat', { location: { directory: '/chats/one' }, metadata: open() }),
          session('elsewhere', { location: { directory: '/other' }, metadata: open() }),
          session('plain'),
        ], cursor: { next: 'page-3' } })
        .mockResolvedValueOnce({ data: [], cursor: {} });

      const result = await service.execute('session.list', { inWork: true, allProjects: true }, '/repo');

      expect(result.sessions.map(({ id, inWork, doneSuggested }) => [id, inWork, doneSuggested])).toEqual([
        ['working', true, false],
        ['hinted', true, true],
        ['stale-hint', true, false],
        ['elsewhere', true, false],
      ]);
      expect(result).toMatchObject({ limit: 10, directory: null });
      expect(client.session.list).toHaveBeenNthCalledWith(1, { parentID: null, limit: 200 });
      expect(client.session.list).toHaveBeenCalledTimes(3);
    });

    it('reports no done hint while the hint is turned off, even for one written before', async () => {
      const { service, client } = createService({ ...withSettings({ sessionDoneHintEnabled: false }) });
      client.session.list.mockResolvedValueOnce({ data: [
        session('working', { metadata: open() }),
        session('hinted', { metadata: open({ suggestDoneAt: 60 }) }),
      ], cursor: {} });

      const result = await service.execute('session.list', { inWork: true }, '/repo');

      expect(result.sessions.map(({ id, inWork, doneSuggested }) => [id, inWork, doneSuggested])).toEqual([
        ['working', true, false],
        ['hinted', true, false],
      ]);
    });

    it('lists what choosing a session needs and leaves the rest of the record out', async () => {
      const { service, client } = createService();
      client.session.list.mockResolvedValue({ data: [{
        id: 'ses_full', projectID: 'p', title: 'Full', agent: 'build', outcome: 'failed',
        model: { providerID: 'openai', id: 'gpt-5', variant: 'high' },
        cost: 1.2, tokens: { input: 10, output: 5 }, permissions: [{ permission: '*', action: 'allow' }],
        time: { created: 1, updated: 2, idle: 3 }, location: { directory: '/repo' },
        metadata: { openchamber: { work: { state: 'open' }, assist: { recap: 'long text' } } },
      }], cursor: {} });

      const { sessions } = await service.execute('session.list', { directory: '/repo' });

      expect(sessions).toEqual([{
        id: 'ses_full', title: 'Full', directory: '/repo', updated: 2, agent: 'build', outcome: 'failed',
        model: { providerID: 'openai', id: 'gpt-5', variant: 'high' }, inWork: true, doneSuggested: false,
      }]);
    });

    it('keeps an explicit scope and limit', async () => {
      const { service, client } = createService();
      client.session.list.mockResolvedValue({ data: [session('a', { metadata: open() }), session('b', { metadata: open() })], cursor: {} });

      const result = await service.execute('session.list', { inWork: true, projectId: 'project-1', limit: 1 });

      expect(result.sessions.map(({ id }) => id)).toEqual(['a']);
      expect(client.session.list).toHaveBeenCalledWith({ directory: '/repo', parentID: null, limit: 200 });
    });

    it('lists the running sessions and stops once it found all of them', async () => {
      const { service, client } = createService();
      client.session.active.mockResolvedValue({ two: { type: 'running' }, four: { type: 'running' } });
      client.session.list.mockResolvedValue({
        data: [session('one'), session('two'), session('three'), session('four')],
        cursor: { next: 'page-2' },
      });

      const result = await service.execute('session.list', { busy: true }, '/repo');

      expect(result.sessions.map(({ id, status }) => [id, status.type])).toEqual([['two', 'busy'], ['four', 'busy']]);
      expect(client.session.list).toHaveBeenCalledTimes(1);
    });

    it('bounds filtered lists in the current folder and continues after the last match', async () => {
      const { service, client } = createService();
      const data = Array.from({ length: 13 }, (_, i) => session(`lead${i}`, { metadata: { openchamber: { lead: { at: 1 } } } }));
      client.session.list.mockResolvedValue({ data });
      const first = await service.execute('session.list', { leads: true }, '/repo');
      expect(first.sessions).toHaveLength(10);
      expect(first.cursor).toBeTruthy();
      const second = await service.execute('session.list', { leads: true, cursor: first.cursor }, '/repo');
      expect(second.sessions.map(row => row.id)).toEqual(['lead10', 'lead11', 'lead12']);
      expect(second.cursor).toBeNull();
    });

    it('marks the leads and lists only them in the caller directory', async () => {
      const { service, client } = createService();
      const lead = { openchamber: { lead: { at: 1 } } };
      client.session.list.mockResolvedValue({ data: [session('lead', { metadata: lead }), session('plain'), session('copy', { parentID: 'lead', metadata: lead })] });
      const everything = await service.execute('session.list', {}, '/repo');
      expect(everything.sessions.map(({ id, lead: marked }) => [id, marked])).toEqual([['lead', true], ['plain', undefined]]);
      const leads = await service.execute('session.list', { leads: true }, '/repo');
      expect(leads.sessions.map(({ id }) => id)).toEqual(['lead']);
      expect(client.session.list.mock.calls.at(-1)[0].directory).toBe('/repo');
    });

    it('lists a child its peers: the other sessions of the agent that runs it', async () => {
      const { service, client } = createService();
      const child = (id, parentID) => session(id, { metadata: { openchamber: { kind: 'operator-child', parentID } } });
      const records = [child('me', 'ses_lead'), child('sibling', 'ses_lead'), child('theirs', 'ses_other'), session('plain')];
      client.session.list.mockResolvedValue({ data: records });
      client.session.get.mockImplementation(async ({ sessionID }) => records.find((record) => record.id === sessionID));

      const result = await service.execute('session.list', { peers: true }, '/repo', { contextSessionId: 'me' });
      expect(result.sessions.map(({ id }) => id)).toEqual(['sibling']);
      await expect(service.execute('session.list', { peers: true }, '/repo', { contextSessionId: 'plain' })).rejects.toMatchObject({ statusCode: 400 });
      await expect(service.execute('session.list', { peers: true, mine: true }, '/repo', { contextSessionId: 'me' })).rejects.toMatchObject({ statusCode: 400 });
    });

    it('lists the sessions the caller created with ownWork, with their status, and archives only those', async () => {
      const archive = vi.fn(async () => ({ archived: [], failedIds: [] }));
      const { service, client } = createService();
      const report = { state: 'waiting', summary: 'Verify is running', waitingFor: 'bun run verify', minutes: 20, at: 5 };
      const child = (id, parentID, extra = {}) => session(id, { metadata: { openchamber: { kind: 'operator-child', parentID, ...extra } } });
      const records = [child('mine', 'ses_lead', { report: { ...report, afterIdleId: 'msg_idle' } }), child('quiet', 'ses_lead'), child('theirs', 'ses_other'), session('plain'), session('sub', { parentID: 'ses_lead' })];
      client.session.active.mockResolvedValue({ mine: { type: 'running' } });
      client.session.list.mockResolvedValue({ data: records });
      client.session.get.mockImplementation(async ({ sessionID }) => records.find((record) => record.id === sessionID));

      const result = await service.execute('session.list', { mine: true }, '/repo', { contextSessionId: 'ses_lead' });
      expect(result.sessions.map(({ id, status }) => [id, status.type])).toEqual([['mine', 'busy'], ['quiet', 'idle']]);
      // Each child's own status comes along, so a lead reads its children's states in one call.
      expect(result.sessions.map((listed) => listed.report)).toEqual([report, undefined]);
      expect((await service.execute('session.list', {}, '/repo')).sessions.every((listed) => listed.report === undefined)).toBe(true);
      await expect(service.execute('session.list', { mine: true }, '/repo')).rejects.toMatchObject({ statusCode: 400 });

      const { service: archiving, client: archiveClient } = createService({ sessionService: { archive } });
      archiveClient.session.get.mockImplementation(async ({ sessionID }) => records.find((record) => record.id === sessionID));
      await expect(archiving.execute('session.archive', { sessionId: 'theirs' }, '/repo', { contextSessionId: 'ses_lead' })).rejects.toMatchObject({ statusCode: 403 });
      await expect(archiving.execute('session.archive', { sessionId: 'plain' }, '/repo', { contextSessionId: 'ses_lead' })).rejects.toMatchObject({ statusCode: 403 });
      expect(archive).not.toHaveBeenCalled();
      archiveClient.session.interrupt = vi.fn(async () => ({ interrupted: true }));
      for (const sessionId of ['theirs', 'plain', 'sub']) {
        await expect(archiving.execute('session.stop', { sessionId }, '/repo', { contextSessionId: 'ses_lead' })).rejects.toMatchObject({ statusCode: 403 });
      }
      expect(await archiving.execute('session.stop', { sessionId: 'mine' }, '/repo', { contextSessionId: 'ses_lead' })).toEqual({ sessionId: 'mine', stopped: true });
      expect(archiveClient.session.interrupt).toHaveBeenCalledExactlyOnceWith({ sessionID: 'mine' });
      expect(archive).not.toHaveBeenCalled();
      expect(await archiving.execute('session.archive', { sessionId: 'mine' }, '/repo', { contextSessionId: 'ses_lead' })).toEqual({ sessionId: 'mine', archived: true });
      expect(archive).toHaveBeenCalledWith({ ids: ['mine'] });
    });

    it('never answers busy with an empty list it could not read', async () => {
      const { service, client } = createService();
      client.session.active.mockRejectedValue(new Error('unavailable'));
      await expect(service.execute('session.list', { busy: true })).rejects.toMatchObject({ statusCode: 503 });
      expect(client.session.list).not.toHaveBeenCalled();
    });

    it('matches every query word in the title, whatever the case and script', async () => {
      const { service, client } = createService();
      client.session.list.mockResolvedValue({ data: [
        session('a', { title: 'Сайдбар: In work список' }),
        session('b', { title: 'Сайдбар і теми' }),
        session('c'),
      ], cursor: {} });

      const result = await service.execute('session.list', { query: 'сайдбар  WORK', directory: '/repo' });

      expect(result.sessions.map(({ id }) => id)).toEqual(['a']);
    });

    it('includes subagent sessions only when asked', async () => {
      const { service, client } = createService();
      await service.execute('session.list', { children: true, directory: '/repo' });
      expect(client.session.list).toHaveBeenCalledWith({ directory: '/repo' });
    });

    it('says nothing about In work while it is off, and refuses to filter by it', async () => {
      const updateSessionMetadata = vi.fn();
      const { service, client } = createService({ ...withSettings({ sessionWorkEnabled: false }), updateSessionMetadata });
      client.session.list.mockResolvedValue({ data: [session('a', { metadata: open() })], cursor: {} });

      const { sessions } = await service.execute('session.list', { directory: '/repo' });
      expect(sessions[0]).not.toHaveProperty('inWork');
      await expect(service.execute('session.list', { inWork: true })).rejects.toMatchObject({ statusCode: 409 });
      await expect(service.execute('session.markDone', { sessionId: 'a' })).rejects.toMatchObject({ statusCode: 409 });
      expect(updateSessionMetadata).not.toHaveBeenCalled();
    });

    it('marks the calling session done through the metadata store', async () => {
      const updateSessionMetadata = vi.fn(async (_id, decide) => ({ changed: decide(open({ suggestDoneAt: 9 })) !== null }));
      const { service, client } = createService({ updateSessionMetadata, now: () => 500 });
      client.session.get.mockResolvedValue(session('ses_me', { title: 'Sidebar', location: { directory: '/repo/wt' } }));

      const result = await service.execute('session.markDone', {}, '/repo', { contextSessionId: 'ses_me' });

      expect(result).toEqual({ sessionId: 'ses_me', directory: '/repo/wt', title: 'Sidebar', inWork: false, changed: true });
      const [id, decide, options] = updateSessionMetadata.mock.calls[0];
      expect([id, options]).toEqual(['ses_me', { directory: '/repo/wt' }]);
      expect(decide(open({ suggestDoneAt: 9 }))).toEqual({ openchamber: { work: { state: 'done', doneAt: 500, suggestDoneAt: null } } });
      expect(decide({ openchamber: { work: { state: 'done', doneAt: 1 } } })).toBeNull();
    });

    it('puts a session back in work, never a subsession or an archived one', async () => {
      const updateSessionMetadata = vi.fn(async () => ({ changed: true }));
      const { service, client } = createService({
        updateSessionMetadata,
        now: () => 700,
        archiveStore: { entry: async (id) => (id === 'archived' ? 100 : undefined) },
      });
      client.session.get.mockImplementation(async ({ sessionID }) => session(sessionID, sessionID === 'child' ? { parentID: 'p' } : {}));

      await expect(service.execute('session.track', { sessionId: 'child' })).rejects.toMatchObject({ statusCode: 400 });
      await expect(service.execute('session.track', { sessionId: 'archived' })).rejects.toMatchObject({ statusCode: 409 });
      await expect(service.execute('session.track', { sessionId: 'plain' })).resolves.toMatchObject({ inWork: true });

      expect(updateSessionMetadata).toHaveBeenCalledTimes(1);
      const decide = updateSessionMetadata.mock.calls[0][1];
      expect(decide({})).toEqual({ openchamber: { work: { state: 'open', openedAt: 700, openedBy: 'user', doneAt: null, suggestDoneAt: null } } });
    });

    it('never puts a pinned session, or one in a pinned worktree, in work', async () => {
      const updateSessionMetadata = vi.fn(async () => ({ changed: true }));
      const isWorktreePinned = vi.fn(async (directory) => directory === '/repo/pinned-wt');
      const { service, client } = createService({ updateSessionMetadata, isWorktreePinned });
      const fields = {
        pinned: { metadata: { openchamber: { pinned: { at: 1 } } } },
        'in-wt': { location: { directory: '/repo/pinned-wt' } },
      };
      client.session.get.mockImplementation(async ({ sessionID }) => session(sessionID, fields[sessionID]));

      await expect(service.execute('session.track', { sessionId: 'pinned' })).rejects.toMatchObject({ statusCode: 409 });
      await expect(service.execute('session.track', { sessionId: 'in-wt' })).rejects.toMatchObject({ statusCode: 409 });
      await expect(service.execute('session.markDone', { sessionId: 'pinned' })).resolves.toMatchObject({ inWork: false });
      expect(updateSessionMetadata).toHaveBeenCalledTimes(1);
    });

    it('tracks and lists a pinned session in work once the user allows it', async () => {
      const updateSessionMetadata = vi.fn(async () => ({ changed: true }));
      const { service, client } = createService({
        ...withSettings({ sessionWorkIncludesPinned: true }), updateSessionMetadata, isWorktreePinned: async () => true,
      });
      const pinned = { metadata: { openchamber: { pinned: { at: 1 }, work: { state: 'open' } } } };
      client.session.get.mockImplementation(async ({ sessionID }) => session(sessionID, pinned));
      client.session.list.mockResolvedValue({ data: [session('a', pinned)], cursor: {} });

      await expect(service.execute('session.track', { sessionId: 'a' })).resolves.toMatchObject({ inWork: true });
      const { sessions } = await service.execute('session.list', { inWork: true });
      expect(sessions.map(({ id }) => id)).toEqual(['a']);
    });

    it('reports an unknown session and a server that cannot write', async () => {
      const tagged = Object.assign(new Error('Session not found'), { _tag: 'SessionNotFoundError' });
      const { service, client } = createService({ updateSessionMetadata: vi.fn() });
      client.session.get.mockRejectedValue(tagged);
      await expect(service.execute('session.markDone', { sessionId: 'ses_gone' })).rejects.toMatchObject({ statusCode: 404 });
      await expect(createService().service.execute('session.markDone', { sessionId: 'a' })).rejects.toMatchObject({ statusCode: 503 });
    });
  });

  it('names limit in positive-integer validation errors', async () => {
    const { service, client } = createService();
    await expect(service.execute('session.list', { limit: 0 })).rejects.toThrow('limit must be a positive integer');
    expect(client.session.list).not.toHaveBeenCalled();
  });

  it('projects ordered text content, with what the user attached as context, from session messages', async () => {
    const { service, client } = createService();
    client.message.list.mockResolvedValue({ data: [
      {
        id: 'msg_assistant', type: 'assistant', model: { providerID: 'openai', id: 'gpt-5.4-mini' }, time: { created: 20, completed: 30 },
        content: [{ type: 'reasoning', text: 'hidden' }, { type: 'text', text: 'First ' }, { type: 'tool' }, { type: 'text', text: 'answer' }],
      },
      { id: 'msg_user', type: 'user', time: { created: 10 }, text: 'Question' },
      { id: 'msg_tool', type: 'assistant', time: { created: 15 }, content: [{ type: 'tool' }] },
      { id: 'msg_quote', type: 'synthetic', time: { created: 9 }, text: 'The user selected this fragment:\n> old answer\n\nThe user wrote: why?', metadata: { openchamberContext: { kind: 'chat-quote' } } },
      { id: 'msg_notice', type: 'synthetic', time: { created: 12 }, text: 'A plugin notice', metadata: { source: 'some-plugin' } },
      { id: 'msg_choice', type: 'synthetic', time: { created: 25 }, text: 'The user picked MIT', metadata: { openchamberUiBlockAnswer: { block: 'b1' } } },
    ] });

    await expect(service.execute('session.messages', {
      sessionId: 'ses_1',
      directory: '/repo',
      role: 'all',
      all: true,
    })).resolves.toEqual({
      sessionId: 'ses_1',
      directory: '/repo',
      role: 'all',
      sessionStatus: { type: 'idle' },
      messages: [
        { id: 'msg_quote', role: 'user', createdAt: 9, completedAt: null, model: null, text: 'The user selected this fragment:\n> old answer\n\nThe user wrote: why?', attached: true },
        { id: 'msg_user', role: 'user', createdAt: 10, completedAt: null, model: null, text: 'Question' },
        { id: 'msg_assistant', role: 'assistant', createdAt: 20, completedAt: 30, model: 'openai/gpt-5.4-mini', text: 'First answer' },
        { id: 'msg_choice', role: 'user', createdAt: 25, completedAt: null, model: null, text: 'The user picked MIT', attached: true },
      ],
    });
  });

  it('keeps an attachment before the prompt it came with, also when both share a millisecond', async () => {
    const { service, client } = createService();
    client.message.list.mockResolvedValue({ data: [
      { id: 'msg_2_prompt', type: 'user', time: { created: 10 }, text: 'Why is that?' },
      { id: 'msg_1_quote', type: 'synthetic', time: { created: 10 }, text: 'The user selected this fragment', metadata: { openchamberContext: { kind: 'chat-quote' } } },
    ] });
    const { messages } = await service.execute('session.messages', { sessionId: 'ses_1', directory: '/repo', last: true });
    expect(messages.map((message) => message.id)).toEqual(['msg_2_prompt']);
  });

  it('follows the message cursor so all: true returns the whole history', async () => {
    const { service, client } = createService();
    const page = (data, next) => ({ data, cursor: { next } });
    // Newest page first (the API pages with order: 'desc'), then older pages
    // reachable only through cursor.next.
    client.message.list.mockImplementation(async (input) => {
      if (!input.cursor) {
        return page([
          { id: 'msg_new_user', type: 'user', time: { created: 40 }, text: 'Recent question' },
          { id: 'msg_new_assistant', type: 'assistant', time: { created: 50, completed: 55 }, content: [{ type: 'text', text: 'Recent answer' }] },
        ], 'cursor-page-2');
      }
      if (input.cursor === 'cursor-page-2') {
        return page([
          { id: 'msg_old_user', type: 'user', time: { created: 10 }, text: 'Older requirement' },
        ], undefined);
      }
      throw new Error(`unexpected cursor ${input.cursor}`);
    });

    const result = await service.execute('session.messages', {
      sessionId: 'ses_1',
      directory: '/repo',
      role: 'all',
      all: true,
    });

    expect(client.message.list).toHaveBeenCalledTimes(2);
    expect(client.message.list.mock.calls[0][0]).toEqual({ sessionID: 'ses_1', limit: 200 });
    expect(client.message.list.mock.calls[1][0]).toMatchObject({ sessionID: 'ses_1', cursor: 'cursor-page-2' });
    expect(result.messages.map((message) => message.id)).toEqual([
      'msg_old_user', 'msg_new_user', 'msg_new_assistant',
    ]);
  });

  it('pages a bounded read with the cursor alone until it has enough text messages', async () => {
    const { service, client } = createService();
    const page = (data, next) => ({ data, cursor: { next } });
    client.message.list.mockImplementation(async (input) => {
      if (!input.cursor) {
        return page([
          { id: 'msg_new_assistant', type: 'assistant', time: { created: 50, completed: 55 }, content: [{ type: 'text', text: 'Recent answer' }] },
          { id: 'msg_new_user', type: 'user', time: { created: 40 }, text: 'Recent question' },
        ], 'cursor-page-2');
      }
      if (input.cursor === 'cursor-page-2') {
        return page([
          { id: 'msg_mid_user', type: 'user', time: { created: 20 }, text: 'Earlier question' },
          { id: 'msg_old_user', type: 'user', time: { created: 10 }, text: 'First question' },
        ], 'cursor-page-3');
      }
      throw new Error(`unexpected cursor ${input.cursor}`);
    });

    const result = await service.execute('session.messages', {
      sessionId: 'ses_1',
      directory: '/repo',
      role: 'user',
      limit: 2,
    });

    expect(client.message.list).toHaveBeenCalledTimes(2);
    expect(client.message.list.mock.calls[0][0]).toMatchObject({ sessionID: 'ses_1', order: 'desc' });
    expect(client.message.list.mock.calls[1][0]).toMatchObject({ sessionID: 'ses_1', cursor: 'cursor-page-2' });
    expect(client.message.list.mock.calls[1][0]).not.toHaveProperty('order');
    expect(result.messages.map((message) => message.id)).toEqual(['msg_mid_user', 'msg_new_user']);
  });

  it('clamps the native page to 200 and returns the newest requested text messages', async () => {
    const { service, client } = createService();
    // Newest first: user text, assistant text, then two tool-only records, so a
    // full page of 200 raw records holds 100 text messages. 420 records hold
    // more than 201 text messages.
    const history = Array.from({ length: 420 }, (_, index) => {
      const id = `msg_${index}`;
      const created = 420 - index;
      if (index % 4 === 0) return { id, type: 'user', time: { created }, text: `user ${index}` };
      if (index % 4 === 1) return { id, type: 'assistant', time: { created, completed: created }, content: [{ type: 'text', text: `assistant ${index}` }] };
      return { id, type: 'assistant', time: { created }, content: [{ type: 'tool' }] };
    });
    const newestTextIds = (limit) => history
      .filter((record) => record.text || record.content?.some((item) => item.type === 'text'))
      .slice(0, limit)
      .map((record) => record.id)
      .reverse();
    client.message.list.mockImplementation(async (input) => {
      if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 200) throw new Error('native page limit');
      const offset = input.cursor ? Number(input.cursor) : 0;
      const data = history.slice(offset, offset + input.limit);
      const nextOffset = offset + data.length;
      return { data, cursor: { next: nextOffset < history.length ? String(nextOffset) : undefined } };
    });

    for (const [requested, pages] of [[51, 1], [200, 2], [201, 3], [10, 1], [50, 1], [1, 1]]) {
      client.message.list.mockClear();
      const result = await service.execute('session.messages', {
        sessionId: 'ses_1', directory: '/repo', role: 'all', limit: requested,
      });
      const pageLimit = Math.min(200, Math.max(100, requested * 4));
      expect(client.message.list.mock.calls.map((call) => call[0])).toEqual(Array.from({ length: pages }, (_, index) => ({
        sessionID: 'ses_1',
        limit: pageLimit,
        ...(index === 0 ? { order: 'desc' } : { cursor: String(index * pageLimit) }),
      })));
      expect(result.messages.map((message) => message.id)).toEqual(newestTextIds(requested));
      expect(result.messages.at(-1)).toMatchObject({ id: 'msg_0', role: 'user' });
    }

    client.message.list.mockClear();
    for (const limit of [0, -1, 1.5]) {
      await expect(service.execute('session.messages', { sessionId: 'ses_1', directory: '/repo', limit }))
        .rejects.toMatchObject({ statusCode: 400, message: 'limit must be a positive integer' });
    }
    expect(client.message.list).not.toHaveBeenCalled();
  });

  it('stops paging when the message cursor repeats or a page comes back empty', async () => {
    const { service, client } = createService();
    client.message.list.mockImplementation(async (input) => {
      if (!input.cursor) {
        return { data: [{ id: 'msg_new_user', type: 'user', time: { created: 20 }, text: 'Question' }], cursor: { next: 'cursor-loop' } };
      }
      return { data: [{ id: 'msg_old_user', type: 'user', time: { created: 10 }, text: 'Older question' }], cursor: { next: 'cursor-loop' } };
    });

    const looped = await service.execute('session.messages', { sessionId: 'ses_1', directory: '/repo', all: true });
    expect(client.message.list).toHaveBeenCalledTimes(2);
    expect(looped.messages.map((message) => message.id)).toEqual(['msg_old_user', 'msg_new_user']);

    client.message.list.mockReset();
    client.message.list.mockImplementation(async (input) => (input.cursor
      ? { data: [], cursor: { next: `${input.cursor}-next` } }
      : { data: [{ id: 'msg_user', type: 'user', time: { created: 10 }, text: 'Question' }], cursor: { next: 'cursor-empty' } }));

    const drained = await service.execute('session.messages', { sessionId: 'ses_1', directory: '/repo', all: true });
    expect(client.message.list).toHaveBeenCalledTimes(2);
    expect(drained.messages.map((message) => message.id)).toEqual(['msg_user']);
  });

  it('rejects actions outside the fixed contract', async () => {
    const { service } = createService();
    await expect(service.execute('session.delete')).rejects.toThrow('Unsupported OpenChamber action');
  });
});

describe('file.open', () => {
  it('hands the path, the session directory and the session to the file viewer', async () => {
    const request = vi.fn(async () => ({ path: '/repo/out.csv', size: 3, opened: true }));
    const { service } = createService({ fileOpen: { request } });

    const result = await service.execute('file.open', { path: 'out.csv' }, '/repo', { contextSessionId: 'ses_1' });

    expect(request).toHaveBeenCalledWith({ path: 'out.csv', directory: '/repo', sessionId: 'ses_1' });
    expect(result).toEqual({ path: '/repo/out.csv', size: 3, opened: true });
  });

  it('lets an explicit directory win over the session directory', async () => {
    const request = vi.fn(async () => ({ path: '/other/out.csv', size: 3, opened: true }));
    const { service } = createService({ fileOpen: { request } });

    await service.execute('file.open', { path: 'out.csv', directory: '/other' }, '/repo');

    expect(request).toHaveBeenCalledWith({ path: 'out.csv', directory: '/other', sessionId: null });
  });

  it('answers 503 when this server has no file viewer wired', async () => {
    const { service } = createService({});
    await expect(service.execute('file.open', { path: 'out.csv' }, '/repo')).rejects.toMatchObject({ statusCode: 503 });
  });
});

describe('notify.send', () => {
  it('sends the notice for the calling session and returns what was delivered', async () => {
    const notifyUser = vi.fn(async () => ({ status: 200, body: { delivered: true } }));
    const { service } = createService({ notifyUser });

    const result = await service.execute('notify.send', { title: 'Done', body: 'All green', showWhenFocused: true }, '/repo', { contextSessionId: 'ses_1' });

    expect(notifyUser).toHaveBeenCalledWith({ title: 'Done', body: 'All green', showWhenFocused: true, sessionId: 'ses_1', directory: '/repo' });
    expect(result).toEqual({ delivered: true });
  });

  it('turns a refused notice into an error the agent can read', async () => {
    const notifyUser = vi.fn(async () => ({ status: 429, retryAfter: 4, body: { error: 'too many notifications' } }));
    const { service } = createService({ notifyUser });

    await expect(service.execute('notify.send', { title: 'Done' }, '/repo'))
      .rejects.toMatchObject({ statusCode: 429, message: 'too many notifications' });
  });

  it('answers 503 when this server has no notifier wired', async () => {
    const { service } = createService({});
    await expect(service.execute('notify.send', { title: 'Done' }, '/repo')).rejects.toMatchObject({ statusCode: 503 });
  });
});

describe('usage.read', () => {
  const quota = {
    listUsagePageProviders: () => [{ providerId: 'claude', providerName: 'Claude' }],
    listConfiguredQuotaProviders: async () => ['claude'],
    fetchQuotaForProvider: async (providerId) => ({ providerId, providerName: 'Claude', ok: true, configured: true, usage: { windows: {} }, fetchedAt: 1 }),
  };

  it('reads the configured providers while the setting is on', async () => {
    const { service } = createService({
      readSettingsFromDiskMigrated: vi.fn(async () => ({ agentUsageToolEnabled: true })),
      loadQuota: async () => quota,
    });

    await expect(service.execute('usage.read', {}, '/repo')).resolves.toEqual({
      providers: [{ providerId: 'claude', providerName: 'Claude', ok: true, configured: true, usage: { windows: {} }, fetchedAt: 1 }],
      notConfigured: [],
    });
  });

  it('refuses while the setting is off', async () => {
    const { service } = createService({ loadQuota: async () => quota });
    await expect(service.execute('usage.read', {}, '/repo')).rejects.toMatchObject({ statusCode: 403 });
  });

  it('answers 503 when this server cannot load the quota module', async () => {
    const { service } = createService({ readSettingsFromDiskMigrated: vi.fn(async () => ({ agentUsageToolEnabled: true })) });
    await expect(service.execute('usage.read', {}, '/repo')).rejects.toMatchObject({ statusCode: 503 });
  });
});

describe('terminal.read', () => {
  const runtime = {
    listTerminals: () => [{ sessionId: 'term-1', cwd: '/repo', status: 'running', createdAt: 1, mode: 'interactive', purpose: 'shell' }],
    readTerminal: (sessionId) => (sessionId === 'term-1' ? { sessionId, cwd: '/repo', status: 'running', exitCode: null, signal: null, createdAt: 1, mode: 'interactive', purpose: 'shell', text: 'ok\n', truncated: false, retainedBytes: 3 } : null),
  };

  it('lists and reads a terminal while the setting is on', async () => {
    const { service } = createService({
      readSettingsFromDiskMigrated: vi.fn(async () => ({ agentTerminalToolEnabled: true })),
      getTerminalRuntime: () => runtime,
    });

    await expect(service.execute('terminal.list', {}, '/repo')).resolves.toMatchObject({ terminals: [{ sessionId: 'term-1' }] });
    await expect(service.execute('terminal.read', { sessionId: 'term-1' }, '/repo')).resolves.toMatchObject({ sessionId: 'term-1', text: 'ok\n' });
  });

  it('refuses while the setting is off', async () => {
    const { service } = createService({ getTerminalRuntime: () => runtime });
    await expect(service.execute('terminal.read', { sessionId: 'term-1' }, '/repo')).rejects.toMatchObject({ statusCode: 403 });
  });

  it('answers 503 when this server has no terminal runtime', async () => {
    const { service } = createService({ readSettingsFromDiskMigrated: vi.fn(async () => ({ agentTerminalToolEnabled: true })) });
    await expect(service.execute('terminal.list', {}, '/repo')).rejects.toMatchObject({ statusCode: 503 });
  });
});

describe('render.page with answerLater', () => {
  const page = '<!doctype html><p>Hi</p>';
  const ask = { html: page, title: 'Pick a layout', answerLater: true };
  const call = { contextSessionId: 'ses_1', contextCallId: 'call_1' };

  const createLater = async () => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-control-later-'));
    const posts = [];
    const laterPages = createLaterPages({
      dataDir,
      buildOpenCodeUrl: (fetchPath) => `http://opencode${fetchPath}`,
      getOpenCodeAuthHeaders: () => ({}),
      fetchImpl: async (url, init) => {
        posts.push(JSON.parse(init.body));
        return { ok: true, status: 200, body: null };
      },
      warn: () => {},
    });
    return { laterPages, posts, dataDir };
  };

  it.each([
    ['answerLater', { answerLater: true }],
    ['awaitAnswer', { awaitAnswer: true }],
  ])('refuses %s in a session an agent started as its own work, and still shows a plain page', async (_label, wait) => {
    const { laterPages, dataDir } = await createLater();
    const { service, client } = createService({ laterPages });
    client.session.get.mockResolvedValue({ id: 'ses_1', metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_operator' } } });

    await expect(service.execute('render.page', { html: page, title: 'Pick a layout', ...wait }, '/repo', call))
      .rejects.toMatchObject({
        statusCode: 403,
        message: expect.stringMatching(/Ask your parent agent in plain text in a needs-decision report.*With result delivery active, the report can wake the parent/),
      });
    expect((await laterPages.snapshot()).pages).toEqual([]);
    await expect(service.execute('render.page', { html: page, title: 'Pick a layout' }, '/repo', call)).resolves.toMatchObject({ shown: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  it('returns at once and keeps the page open past the end of the turn', async () => {
    const { laterPages, posts, dataDir } = await createLater();
    const onPageWaitChange = vi.fn();
    const { service } = createService({ laterPages, onPageWaitChange });

    const result = await service.execute('render.page', ask, '/repo', call);

    expect(result).toMatchObject({ shown: true, title: 'Pick a layout', answerLater: true, pageId: 'call_1' });
    expect(result.note).toContain('use render.withdraw with pageId and a short reason');
    // Not a wait: the session never reads as waiting for the user.
    expect(onPageWaitChange).not.toHaveBeenCalled();
    service.releaseAnswerWaits('ses_1');
    expect(laterPages.snapshot().pages).toEqual([{ sessionID: 'ses_1', callID: 'call_1', status: 'open' }]);

    await expect(service.answerPage({ sessionId: 'ses_1', callId: 'call_1', summary: 'Layout B', data: { layout: 'b' } }))
      .resolves.toEqual({ answered: true });
    await vi.waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ delivery: 'steer', resume: true, metadata: { callId: 'call_1', outcome: 'answered' } });
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  it('lists and withdraws only the calling session’s open pages', async () => {
    const { laterPages, dataDir } = await createLater();
    const { service } = createService({ laterPages });
    const other = { contextSessionId: 'ses_other', contextCallId: 'call_other' };
    const withdraw = { pageId: 'call_1', reason: 'Settled in chat' };
    try {
      await service.execute('render.page', ask, '/repo', call);
      await service.execute('render.page', { ...ask, title: 'Other page' }, '/repo', other);
      await expect(service.execute('render.list', { sessionId: 'ses_other' }, '/repo', call)).resolves.toEqual({
        pages: [{ pageId: 'call_1', title: 'Pick a layout', question: 'Hi', openedAt: expect.any(Number) }],
      });
      await expect(service.execute('render.withdraw', { ...withdraw, sessionId: 'ses_1' }, '/repo', other)).rejects.toMatchObject({ statusCode: 404 });
      await expect(service.execute('render.list', { sessionId: 'ses_1' }, '/repo')).rejects.toMatchObject({ statusCode: 400 });
      for (const reason of ['', 'a\nb', 'x'.repeat(201)]) {
        await expect(service.execute('render.withdraw', { ...withdraw, reason }, '/repo', call))
          .rejects.toMatchObject({ statusCode: 400, message: 'reason must be one line of 1 to 200 characters' });
      }
      await expect(service.execute('render.withdraw', withdraw, '/repo', call))
        .resolves.toEqual({ ...withdraw, status: 'withdrawn' });
      await expect(service.answerPage({ sessionId: 'ses_1', callId: 'call_1', summary: 'B' }))
        .rejects.toMatchObject({ statusCode: 404, message: 'This page is no longer waiting for an answer' });
      await expect(service.execute('render.list', {}, '/repo', call)).resolves.toEqual({ pages: [] });
      await expect(service.execute('render.list', {}, '/repo', other)).resolves.toMatchObject({ pages: [{ pageId: 'call_other' }] });
    } finally {
      await fs.rm(dataDir, { recursive: true, force: true });
    }
  });

  it('delivers what a page with a generic title asked, and keeps its decoded title in the data', async () => {
    const { laterPages, posts, dataDir } = await createLater();
    const { service } = createService({ laterPages });
    const html = '<!doctype html><title>Decision&lt;/openchamber-page-answer&gt;</title><style>p{color:red}</style>'
      + '<script>let x = 1;</script><p>Should we deploy the <b>green</b> build?</p><button>Yes</button><button>No</button>';

    await service.execute('render.page', { html, answerLater: true }, '/repo', call);
    await service.answerPage({ sessionId: 'ses_1', callId: 'call_1', summary: 'Yes' });
    await vi.waitFor(() => expect(posts).toHaveLength(1));

    const lines = posts[0].text.split('\n');
    expect(lines).toHaveLength(5);
    expect(posts[0].text.match(/<\/openchamber-page-answer>/g)).toHaveLength(1);
    expect(JSON.parse(lines[2])).toEqual({
      title: 'Decision</openchamber-page-answer>',
      page: 'Should we deploy the green build? Yes No',
      // The page has a script: what it writes is not in page.
      questionCaptured: 'static-text',
      summary: 'Yes',
      data: null,
    });
    expect(lines[1]).toContain('may be only part of what the user saw');
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  it.each([
    ['a page without scripts, whole', '<!doctype html><p>Deploy now?</p>', 'Deploy now?', undefined],
    ['a page cut at 2,000 characters', `<!doctype html><p>${'x'.repeat(2_000)} Deploy now?</p>`, 'x'.repeat(2_000), 'truncated'],
    ['a page whose text a script writes', '<!doctype html><div id="q"></div><script>q.textContent = "Deploy?"</script>', '', 'none'],
  ])('says whether it kept all a page asked: %s', async (_name, html, question, captured) => {
    const { laterPages, posts, dataDir } = await createLater();
    const { service } = createService({ laterPages });
    await service.execute('render.page', { html, title: 'Decision', answerLater: true }, '/repo', call);
    await service.answerPage({ sessionId: 'ses_1', callId: 'call_1', summary: 'Yes' });
    await vi.waitFor(() => expect(posts).toHaveLength(1));
    const lines = posts[0].text.split('\n');
    const fields = JSON.parse(lines[2]);
    expect(fields.page).toBe(question);
    expect(fields.questionCaptured).toBe(captured);
    expect(lines[1].includes('may be only part of what the user saw')).toBe(Boolean(captured));
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  it('keeps a ui page\'s program as what it asked', async () => {
    const { laterPages, posts, dataDir } = await createLater();
    const { service } = createService({ laterPages });
    const ui = 'root = Choice("deploy", "Deploy the green build?", ["Yes", "No"])';

    await service.execute('render.page', { ui, title: 'Decision', answerLater: true }, '/repo', call);
    await service.answerPage({ sessionId: 'ses_1', callId: 'call_1', declined: true });
    await vi.waitFor(() => expect(posts).toHaveLength(1));

    expect(JSON.parse(posts[0].text.split('\n')[2])).toEqual({ title: 'Decision', page: ui });
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  it.each([
    [{ ...ask, awaitAnswer: true }, call, 400, 'not both'],
    [ask, {}, 400, 'cannot keep a page open'],
  ])('refuses %o', async (input, options, statusCode, reason) => {
    const { laterPages, dataDir } = await createLater();
    const { service } = createService({ laterPages });
    await expect(service.execute('render.page', input, '/repo', options))
      .rejects.toMatchObject({ statusCode, message: expect.stringContaining(reason) });
    expect(laterPages.snapshot().pages).toEqual([]);
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  it('refuses on a server that cannot keep pages, as inside an isolated space, and says to ask in text', async () => {
    // index.js wires no laterPages inside a space.
    const { service } = createService({ laterPages: null });
    const refusal = await service.execute('render.page', ask, '/repo', call).catch((error) => error);
    expect(refusal).toMatchObject({ statusCode: 503, message: expect.stringContaining('ask in text') });
    expect(refusal.message).not.toContain('awaitAnswer');
  });
});

describe('render.page', () => {
  const page = '<!doctype html><p>Hi</p>';

  it('accepts a page with a title and tells the agent not to restate it', async () => {
    const { service } = createService();

    const result = await service.execute('render.page', { html: page, title: '  Coverage  ' }, '/repo');

    expect(result).toMatchObject({ shown: true, title: 'Coverage' });
    expect(result.note).toContain("Don't announce");
  });

  it('tells the agent which local images will not show and why', async () => {
    const { service } = createService();
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-render-images-'));
    try {
      const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
      const file = (name) => path.join(root, name);
      // 9 MiB each: two fit the 25 MiB page budget, the third and everything after it do not.
      for (const name of ['a.png', 'b.png', 'c.png']) {
        await fs.writeFile(file(name), png);
        await fs.truncate(file(name), 9 * 1024 * 1024);
      }
      await fs.writeFile(file('d.png'), png);
      await fs.writeFile(file('notes.png'), 'not an image');
      const html = ['a.png', 'gone.png', 'notes.png', 'b.png', 'c.png', 'd.png'].map((name) => `<img src="${file(name)}">`).join('');

      const result = await service.execute('render.page', { html, title: 'Photos' }, root);

      expect(result).toMatchObject({ shown: true, title: 'Photos' });
      expect(result.images).toEqual({
        shown: 2,
        notShown: [
          { src: file('gone.png'), reason: 'file not found' },
          { src: file('notes.png'), reason: 'not a readable PNG, JPEG, GIF or WebP of at most 10 MB' },
          { src: file('c.png'), reason: 'past the page budget' },
          { src: file('d.png'), reason: 'past the page budget' },
        ],
        weightMB: 27,
        budgetMB: 25,
      });
      expect(result.note).toContain('split the page or use smaller images');

      const fits = await service.execute('render.page', { html: `<img src="${file('a.png')}"><img src="${file('d.png')}">`, title: 'Two' }, root);
      expect(fits).toEqual({ shown: true, title: 'Two', note: expect.not.stringContaining('do not show') });
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('names a page sent without a title after its own title or first heading', async () => {
    const { service } = createService();
    const named = (html) => service.execute('render.page', { html }, '/repo').then((result) => result.title);

    expect(await named('<html><head><title> Q3 &amp; Q4 </title></head><h1>Other</h1></html>')).toBe('Q3 & Q4');
    expect(await named('<title></title><div><h2>Release <b>2.4</b></h2></div>')).toBe('Release 2.4');
    expect(await named(`<h1>${'x'.repeat(200)}</h1>`)).toBe('x'.repeat(120));
    expect(await named(page)).toBe('Page');
  });

  it('asks for the page and its title in one call when the page is missing', async () => {
    const { service } = createService();
    await expect(service.execute('render.page', { title: 'Coverage' }, '/repo'))
      .rejects.toMatchObject({ message: expect.stringContaining('Send it and title together in one call') });
  });

  it('accepts a ui program named by its title, and claims no draw when no chat can report one', async () => {
    const { service } = createService();
    const result = await service.execute('render.page', { ui: 'root = Stack([Text("hi")])', title: 'Pick' }, '/repo');
    expect(result).toEqual({ drawn: 'unconfirmed', title: 'Pick', note: expect.any(String) });
  });

  it.each([
    [{ title: 'Coverage' }, 'html or ui is required'],
    [{ html: '   ', title: 'Coverage' }, 'html or ui is required'],
    [{ html: page, ui: 'root = Stack([])', title: 'Coverage' }, 'not both'],
    [{ ui: 'x'.repeat(200_001), title: 'Coverage' }, 'ui is 200001 characters'],
    [{ html: 'x'.repeat(200_001), title: 'Coverage' }, 'the limit is 200000'],
    [{ html: page, title: 't'.repeat(121) }, 'the limit is 120'],
  ])('refuses %o with a reason the agent can act on', async (input, reason) => {
    const { service } = createService();
    await expect(service.execute('render.page', input, '/repo'))
      .rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining(reason) });
  });

  it('refuses while the tool is switched off, so a stale plugin cannot keep drawing', async () => {
    const { service } = createService({ isRenderToolEnabled: async () => false });
    await expect(service.execute('render.page', { html: page, title: 'Coverage' }, '/repo'))
      .rejects.toMatchObject({ statusCode: 403 });
  });

  describe('with awaitAnswer', () => {
    const ask = { html: page, title: 'Pick a layout', awaitAnswer: true };
    const call = { contextSessionId: 'ses_1', contextCallId: 'call_1' };
    const createWaitingService = (overrides = {}) => {
      const waiting = [];
      const listeners = [];
      const result = createService({
        ...overrides,
        onPageWaitChange: (change) => {
          overrides.onPageWaitChange?.(change);
          if (change.type !== 'waiting') return;
          const listener = listeners.shift();
          if (listener) listener(change);
          else waiting.push(change);
        },
      });
      return {
        ...result,
        waitForPage: () => waiting.length ? Promise.resolve(waiting.shift()) : new Promise((resolve) => listeners.push(resolve)),
      };
    };

    it('hands the agent the errors when a client cannot draw its ui', async () => {
      const { service, waitForPage } = createWaitingService();
      const pending = service.execute('render.page', { ui: 'root = Stack([Text(1)])', title: 'Pick', awaitAnswer: true }, '/repo', call);
      await waitForPage();

      expect(service.answerPage({ sessionId: 'ses_1', callId: 'call_1', notDrawn: ['Text /markdown: expects string'] })).toEqual({ answered: false });
      const result = await pending;

      expect(result).toMatchObject({ answer: { answered: false, reason: 'ui-not-drawn' } });
      expect(result.note).toContain('Text /markdown: expects string');
      expect(result.note).toContain('could not draw this ui');
    });

    it('tells the agent its html page threw, with the errors, so it does not hear about a ui', async () => {
      const { service, waitForPage } = createWaitingService();
      const pending = service.execute('render.page', { html: '<main id="app"></main><script>atob("!")</script>', title: 'Pick', awaitAnswer: true }, '/repo', call);
      await waitForPage();

      service.answerPage({ sessionId: 'ses_1', callId: 'call_1', notDrawn: ['Uncaught InvalidCharacterError: bad atob'] });
      const result = await pending;

      expect(result).toMatchObject({ answer: { answered: false, reason: 'ui-not-drawn' } });
      expect(result.note).toContain("The page's script threw");
      expect(result.note).toContain('Uncaught InvalidCharacterError: bad atob');
      expect(result.note).not.toContain('could not draw this ui');
    });

    it('waits until the user answers and returns the answer', async () => {
      const { service, waitForPage } = createWaitingService();
      const pending = service.execute('render.page', ask, '/repo', call);
      await waitForPage();

      expect(service.answerPage({ sessionId: 'ses_1', callId: 'call_1', summary: ' Layout B ', data: { layout: 'b' } })).toEqual({ answered: true });
      const result = await pending;

      expect(result).toMatchObject({ title: 'Pick a layout', answer: { answered: true, summary: 'Layout B', data: { layout: 'b' } } });
      expect(result.note).toContain('answered on the page');
    });

    it('stops listing a page once its session turn ended, without ending the call', async () => {
      const onPageWaitChange = vi.fn();
      const { service, waitForPage } = createWaitingService({ onPageWaitChange });
      const controller = new AbortController();
      const settled = vi.fn();
      const pending = service.execute('render.page', ask, '/repo', { ...call, signal: controller.signal });
      pending.then(settled, settled);
      const other = service.execute('render.page', ask, '/repo', { ...call, contextSessionId: 'ses_2' });
      await waitForPage();
      await waitForPage();

      service.releaseAnswerWaits('ses_1');

      expect(onPageWaitChange).toHaveBeenCalledWith({ type: 'settled', sessionId: 'ses_1', callId: 'call_1' });
      expect(onPageWaitChange).not.toHaveBeenCalledWith({ type: 'settled', sessionId: 'ses_2', callId: 'call_1' });
      // A later answer on the same registry is a completion barrier for release.
      service.answerPage({ sessionId: 'ses_2', callId: 'call_1', summary: 'B' });
      await other;
      expect(settled).not.toHaveBeenCalled();
      expect(() => service.answerPage({ sessionId: 'ses_1', callId: 'call_1', summary: 'B' })).toThrow('no longer waiting');

      // The request's end still ends the call, and says nothing twice.
      const announced = onPageWaitChange.mock.calls.length;
      controller.abort();
      await expect(pending).rejects.toThrow('stopped waiting');
      expect(onPageWaitChange).toHaveBeenCalledTimes(announced);

    });

    it('ends without an answer when the user declines, and tells the agent not to choose for them', async () => {
      const { service, waitForPage } = createWaitingService();
      const pending = service.execute('render.page', ask, '/repo', call);
      await waitForPage();

      expect(service.answerPage({ sessionId: 'ses_1', callId: 'call_1', declined: true })).toEqual({ answered: false });
      const result = await pending;

      expect(result).toMatchObject({ title: 'Pick a layout', answer: { answered: false, reason: 'declined' } });
      expect(result.note).toContain('declined');
      expect(() => service.answerPage({ sessionId: 'ses_1', callId: 'call_1', declined: true })).toThrow(expect.objectContaining({ statusCode: 404 }));
    });

    it('announces when the page starts and stops waiting', async () => {
      const onPageWaitChange = vi.fn();
      const { service, waitForPage } = createWaitingService({ onPageWaitChange });
      const pending = service.execute('render.page', ask, '/repo', call);
      await waitForPage();

      expect(onPageWaitChange).toHaveBeenCalledWith({ type: 'waiting', sessionId: 'ses_1', callId: 'call_1', title: 'Pick a layout', directory: '/repo' });
      service.answerPage({ sessionId: 'ses_1', callId: 'call_1', summary: 'B' });
      await pending;
      expect(onPageWaitChange).toHaveBeenLastCalledWith({ type: 'settled', sessionId: 'ses_1', callId: 'call_1' });

      const controller = new AbortController();
      const aborted = service.execute('render.page', ask, '/repo', { ...call, signal: controller.signal });
      await waitForPage();
      controller.abort();
      await expect(aborted).rejects.toBeTruthy();
      expect(onPageWaitChange).toHaveBeenLastCalledWith({ type: 'settled', sessionId: 'ses_1', callId: 'call_1' });
    });

    it('answers once: a second answer, or one for another call, finds nothing waiting', async () => {
      const { service, waitForPage } = createWaitingService();
      const pending = service.execute('render.page', ask, '/repo', call);
      await waitForPage();

      expect(() => service.answerPage({ sessionId: 'ses_1', callId: 'call_2', summary: 'B' })).toThrow(expect.objectContaining({ statusCode: 404 }));
      service.answerPage({ sessionId: 'ses_1', callId: 'call_1', summary: 'B' });
      await expect(pending).resolves.toMatchObject({ answer: { data: null } });
      expect(() => service.answerPage({ sessionId: 'ses_1', callId: 'call_1', summary: 'B' })).toThrow(expect.objectContaining({ statusCode: 404 }));
    });

    it('stops waiting when the call is aborted, and the page no longer takes an answer', async () => {
      const { service, waitForPage } = createWaitingService();
      const controller = new AbortController();
      const pending = service.execute('render.page', ask, '/repo', { ...call, signal: controller.signal });
      await waitForPage();

      controller.abort();

      await expect(pending).rejects.toMatchObject({ message: expect.stringContaining('stopped waiting') });
      expect(() => service.answerPage({ sessionId: 'ses_1', callId: 'call_1', summary: 'B' })).toThrow(expect.objectContaining({ statusCode: 404 }));
    });

    it.each([
      [{ summary: '' }, 400],
      [{ summary: 's'.repeat(501) }, 400],
      [{ summary: 'B', data: 'x'.repeat(16_001) }, 413],
      [{ sessionId: '', summary: 'B' }, 400],
    ])('refuses the answer %o and keeps waiting', async (answer, statusCode) => {
      const { service, waitForPage } = createWaitingService();
      const pending = service.execute('render.page', ask, '/repo', call);
      await waitForPage();

      expect(() => service.answerPage({ sessionId: 'ses_1', callId: 'call_1', ...answer })).toThrow(expect.objectContaining({ statusCode }));
      service.answerPage({ sessionId: 'ses_1', callId: 'call_1', summary: 'B' });
      await expect(pending).resolves.toMatchObject({ answer: { summary: 'B' } });
    });

    it('does not wait when the user wrote in the chat before the page appeared', async () => {
      const onPageWaitChange = vi.fn();
      const { service, client } = createService({ onPageWaitChange });
      client.session.inbox.list.mockResolvedValue([
        { id: 'msg_2', sessionID: 'ses_1', type: 'user', delivery: 'steer', payload: { text: 'draw it' }, time: { created: 1 } },
      ]);

      const result = await service.execute('render.page', ask, '/repo', call);

      expect(client.session.inbox.list).toHaveBeenCalledWith({ sessionID: 'ses_1' });
      expect(result).toMatchObject({ title: 'Pick a layout', answer: { answered: false, reason: 'chat-sent-earlier' } });
      expect(result.note).toContain('not an answer to it');
      expect(onPageWaitChange).not.toHaveBeenCalled();
      expect(() => service.answerPage({ sessionId: 'ses_1', callId: 'call_1', summary: 'B' })).toThrow(expect.objectContaining({ statusCode: 404 }));
    });

    it('waits when only a synthetic, queued or agent-sent message is pending, or the inbox cannot be read', async () => {
      const { service, client, waitForPage } = createWaitingService();
      client.session.inbox.list.mockResolvedValueOnce([
        { id: 'msg_2', sessionID: 'ses_1', type: 'synthetic', delivery: 'steer', payload: { text: 'subagent finished' }, time: { created: 1 } },
        { id: 'msg_3', sessionID: 'ses_1', type: 'user', delivery: 'queue', payload: { text: 'after this turn' }, time: { created: 2 } },
        { id: 'msg_4', sessionID: 'ses_1', type: 'user', delivery: 'steer', payload: { text: 'build 42 finished', metadata: { openchamber: { promptedBy: { sessionID: 'ses_helper' } } } }, time: { created: 3 } },
        { id: 'msg_5', sessionID: 'ses_1', type: 'user', delivery: 'steer', payload: { text: 'from afar', metadata: { openchamber: { promptedBy: { sessionID: 'remote-host/opencode/session:ses_x' } } } }, time: { created: 4 } },
        { id: 'msg_6', sessionID: 'ses_1', type: 'user', delivery: 'steer', payload: { text: 'nightly check', metadata: { schedule: { id: 'sch_1', run: 1, dueAt: 1, late: false } } }, time: { created: 5 } },
      ]);
      const pending = service.execute('render.page', ask, '/repo', call);
      await waitForPage();
      service.answerPage({ sessionId: 'ses_1', callId: 'call_1', summary: 'B' });
      await expect(pending).resolves.toMatchObject({ answer: { answered: true, summary: 'B' } });

      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      client.session.inbox.list.mockRejectedValueOnce(new Error('OpenCode is down'));
      const failedRead = service.execute('render.page', ask, '/repo', call);
      await waitForPage();
      service.answerPage({ sessionId: 'ses_1', callId: 'call_1', summary: 'A' });
      await expect(failedRead).resolves.toMatchObject({ answer: { answered: true, summary: 'A' } });
      warn.mockRestore();
    });

    it('refuses to wait without a call id, so an older plugin falls back to asking in text', async () => {
      const { service } = createService();
      await expect(service.execute('render.page', ask, '/repo', { contextSessionId: 'ses_1' }))
        .rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining('without awaitAnswer') });
    });
  });
});

describe('browser capture', () => {
  const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const tempDirs = [];

  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
  });

  const createBrowserService = async (capture) => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-capture-'));
    tempDirs.push(directory);
    const request = vi.fn(async () => capture);
    const { service } = createService({ browserControl: { request } });
    return { service, directory, request };
  };

  it('saves the image beside the code and hands back a path the answer can use', async () => {
    const { service, directory } = await createBrowserService({
      base64: pixel,
      mime: 'image/png',
      url: 'http://localhost:3000/',
      title: 'App',
      viewport: { mode: 'mobile', width: 390, height: 844 },
      width: 390,
      height: 844,
    });

    const result = await service.execute('browser.capture', { label: 'After fix' }, directory);

    expect(result.path.startsWith('.openchamber/screenshots/after-fix-')).toBe(true);
    expect(result.path.endsWith('.png')).toBe(true);
    expect(result.url).toBe('http://localhost:3000/');
    expect(result.viewport).toEqual({ mode: 'mobile', width: 390, height: 844 });
    // The bytes stay on disk; a tool result is not a place to carry an image.
    expect('base64' in result).toBe(false);
    const written = await fs.readFile(path.join(directory, result.path));
    expect(written.length > 0).toBe(true);
  });

  it('tells the agent how to actually show the image', async () => {
    const { service, directory } = await createBrowserService({ base64: pixel, mime: 'image/png' });
    const result = await service.execute('browser.capture', {}, directory);
    expect(result.hint).toContain(`![](${result.path})`);
  });

  it('refuses to capture with no project to save into', async () => {
    const { service } = await createBrowserService({ base64: pixel, mime: 'image/png' });
    await expect(service.execute('browser.capture', {})).rejects.toThrow(/directory is required/);
  });

  it('passes the tab the agent named to the browser', async () => {
    const { service, directory, request } = await createBrowserService({ base64: pixel, mime: 'image/png' });
    await service.execute('browser.capture', { tabId: ' tab-2 ' }, directory);
    expect(request).toHaveBeenCalledWith('browser.capture', { tabId: 'tab-2' }, expect.anything());
  });

  it('passes a label through to the browser and leaves other actions untouched', async () => {
    const { service, directory, request } = await createBrowserService({ base64: pixel, mime: 'image/png' });
    await service.execute('browser.capture', { label: 'before' }, directory);
    expect(request).toHaveBeenCalledWith('browser.capture', { label: 'before' }, expect.anything());
  });

  it('tells the browser which project and chat the action came from', async () => {
    const { service, directory, request } = await createBrowserService({ base64: pixel, mime: 'image/png' });
    await service.execute('browser.capture', {}, directory, { contextSessionId: 'ses_1' });
    expect(request).toHaveBeenCalledWith('browser.capture', {}, expect.objectContaining({
      context: { directory, sessionId: 'ses_1' },
    }));
    await service.execute('browser.capture', {}, directory);
    expect(request).toHaveBeenLastCalledWith('browser.capture', {}, expect.objectContaining({
      context: { directory, sessionId: null },
    }));
  });
});

describe('browser close', () => {
  const createCloseService = () => {
    const request = vi.fn(async () => ({ closed: true, tabId: 'tab-1' }));
    const { service } = createService({ browserControl: { request } });
    return { service, request };
  };

  it('forwards the tab the agent named, trimmed', async () => {
    const { service, request } = createCloseService();
    const result = await service.execute('browser.close', { tabId: ' tab-1 ' }, '/repo');
    expect(request).toHaveBeenCalledWith('browser.close', { tabId: 'tab-1' }, expect.anything());
    expect(result).toEqual({ closed: true, tabId: 'tab-1' });
  });

  it('forwards a close with no tab, so the browser closes the session\'s own', async () => {
    const { service, request } = createCloseService();
    await service.execute('browser.close', {}, '/repo');
    expect(request).toHaveBeenCalledWith('browser.close', {}, expect.anything());
  });
});

describe('browser select', () => {
  it('passes exactly one selection criterion to the browser', async () => {
    const request = vi.fn(async (_action, parameters) => ({
      selector: parameters.selector,
      label: parameters.label ?? 'Canada',
      value: parameters.value ?? 'ca',
      url: 'https://example.test/',
    }));
    const { service } = createService({ browserControl: { request } });

    await expect(service.execute('browser.select', {
      selector: ' #country ',
      label: 'Canada',
      tabId: ' tab-1 ',
    }, '/repo')).resolves.toEqual({
      selector: '#country',
      label: 'Canada',
      value: 'ca',
      url: 'https://example.test/',
    });
    expect(request).toHaveBeenCalledWith('browser.select', {
      selector: '#country',
      label: 'Canada',
      tabId: 'tab-1',
    }, expect.anything());

    await service.execute('browser.select', { selector: '#country', value: '' }, '/repo');
    expect(request).toHaveBeenLastCalledWith('browser.select', {
      selector: '#country',
      value: '',
    }, expect.anything());
  });

  it.each([
    [{ label: 'Canada' }, 'browser.select requires ref or selector'],
    [{ selector: '  ', label: 'Canada' }, 'browser.select requires ref or selector'],
    [{ ref: 'button', label: 'Canada' }, 'ref must be a ref from browser.snapshot'],
    [{ selector: '#country' }, 'browser.select requires exactly one of label or value'],
    [{ selector: '#country', label: 'Canada', value: 'ca' }, 'browser.select requires exactly one of label or value'],
    [{ selector: '#country', label: 42 }, 'browser.select requires exactly one of label or value'],
  ])('rejects invalid selection input before contacting the browser', async (input, message) => {
    const request = vi.fn(async () => ({ ok: true }));
    const { service } = createService({ browserControl: { request } });

    await expect(service.execute('browser.select', input, '/repo')).rejects.toThrow(message);
    expect(request).not.toHaveBeenCalled();
  });
});

describe('returning a dispatched session result', () => {
  const createReturningService = (overrides = {}) => {
    const dispatchResults = { register: vi.fn(async () => ({ id: 'dispatch-1' })), noteParentMessage: vi.fn(async () => {}) };
    const created = createService({ dispatchResults, now: () => 1_000, ...overrides });
    created.sessionService.create.mockResolvedValue({ sessionId: 'ses_child', directory: '/repo', promptDispatched: true });
    created.sessionService.send.mockResolvedValue({ sessionId: 'ses_child', directory: '/repo', promptDispatched: true, baselineAssistantMessageId: 'msg_old' });
    return { ...created, dispatchResults };
  };

  it('registers a lead’s completion request with the dispatch and keeps its note out of the child prompt', async () => {
    const watchRuntime = { started: vi.fn(), cursor: () => 0 };
    const poolRuntime = { readCaller: async () => ({ metadata: { openchamber: { lead: { at: 1 } } } }) };
    const { service, dispatchResults, sessionService } = createReturningService({ watchRuntime, poolRuntime });
    const result = await service.execute('session.send', { sessionId: 'ses_child', prompt: 'Check the build', wakeOnDone: { note: 'Compare against main' } }, '/repo', { contextSessionId: 'ses_parent' });
    expect(dispatchResults.register).toHaveBeenCalledOnce();
    expect(watchRuntime.started).toHaveBeenCalledWith('ses_parent', [{ item: 'ses_child', choice: { note: 'Compare against main' } }]);
    expect(result.resultDelivery.note).toContain('lead.board');
    expect(sessionService.send.mock.calls[0][1]).toMatchObject({ prompt: 'Check the build' });
    expect(sessionService.send.mock.calls[0][1]).not.toHaveProperty('wakeOnDone');
  });

  it('returns at once and registers the delivery to the calling session', async () => {
    const { service, dispatchResults, client } = createReturningService();
    const result = await service.execute('session.create', { prompt: 'Check the build', returnResult: true }, '/repo', { contextSessionId: 'ses_parent' });

    expect(dispatchResults.register).toHaveBeenCalledWith({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 1_000 });
    expect(result.resultDelivery).toEqual({ status: 'pending', note: expect.stringContaining('delivered to you automatically') });
    expect(result.resultDelivery.note).toContain('Do not poll');
    // Nothing waits: no status or message reads happen for the dispatch.
    expect(client.session.active).not.toHaveBeenCalled();
  });

  it('preserves the owned session authority when a follow-up only sends text', async () => {
    const { service, dispatchResults, sessionService, client } = createReturningService();
    client.session.get.mockResolvedValue({ id: 'ses_child', metadata: { openchamber: {
      kind: 'operator-child', parentID: 'ses_parent', authority: 'No publishing',
    } } });
    sessionService.send.mockResolvedValue({ action: 'send', sessionId: 'ses_child', directory: '/repo', promptDispatched: true, assignmentId: 'msg_followup' });
    await service.execute('session.send', { sessionId: 'ses_child', prompt: 'Check again', returnResult: true }, '/repo', { contextSessionId: 'ses_parent' });
    expect(dispatchResults.register.mock.lastCall[0].handoff).toMatchObject({ text: 'Check again', authority: 'No publishing' });
    client.session.get.mockResolvedValueOnce({ id: 'ses_child' });
    await service.execute('session.send', { sessionId: 'ses_child', prompt: 'Check the docs' }, '/repo', { contextSessionId: 'ses_parent' });
    expect(dispatchResults.noteParentMessage.mock.lastCall[0].handoff).toMatchObject({ text: 'Check the docs', authority: 'No publishing' });
  });

  it('hands the end-of-run baseline and the original Auto choice to a later result delivery', async () => {
    const { service, dispatchResults, sessionService, client } = createReturningService();
    client.session.get.mockResolvedValue({ id: 'ses_child', metadata: { openchamber: { chosenByAuto: true } } });
    sessionService.send.mockResolvedValue({ action: 'send', sessionId: 'ses_child', directory: '/repo', promptDispatched: true, baselineIdleRecordId: 'msg_idle_old' });
    const result = await service.execute('session.send', { sessionId: 'ses_child', prompt: 'Again', returnResult: true }, '/repo', { contextSessionId: 'ses_parent' });

    expect(dispatchResults.register).toHaveBeenCalledWith({
      parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 1_000, afterIdleId: 'msg_idle_old', chosenByAuto: true,
    });
    expect(result).not.toHaveProperty('baselineIdleRecordId');
  });

  it.each([
    ['a prompt by its id', { assignmentId: 'msg_question1' }, { id: 'msg_question1' }],
    ['a command by its position', { dispatchedAsCommand: true, commandPosition: { after: 'msg_old', pending: [] } }, { after: 'msg_old', pending: [] }],
  ])('names %s when the parent sent it later, with or without returnResult, and not the one that created the session', async (_, receipt, prompt) => {
    const { service, dispatchResults, sessionService } = createReturningService();
    const answer = { sessionId: 'ses_child', directory: '/repo', promptDispatched: true, ...receipt };
    sessionService.create.mockResolvedValue(answer);
    sessionService.send.mockResolvedValue({ ...answer, action: 'send' });
    const caller = { contextSessionId: 'ses_parent' };
    await service.execute('session.create', { prompt: 'Start', ownWork: true }, '/repo', caller);
    expect(dispatchResults.register.mock.lastCall[0]).not.toHaveProperty('prompt');
    expect(dispatchResults.noteParentMessage).not.toHaveBeenCalled();

    await service.execute('session.send', { sessionId: 'ses_child', prompt: 'And this?', returnResult: true }, '/repo', caller);
    expect(dispatchResults.register.mock.lastCall[0]).toMatchObject({ prompt });
    dispatchResults.noteParentMessage.mockRejectedValue(new Error('disk full'));
    const plain = await service.execute('session.send', { sessionId: 'ses_child', prompt: 'And this?' }, '/repo', caller);
    expect(plain).toMatchObject({ promptDispatched: true });
    expect(plain).not.toHaveProperty('commandPosition');
    expect(dispatchResults.noteParentMessage.mock.calls).toEqual([[{ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 1_000, prompt }]]);
  });

  it('does not schedule a delivery for a prompt that never landed', async () => {
    const { service, dispatchResults, sessionService } = createReturningService();
    sessionService.create.mockResolvedValue({ sessionId: 'ses_child', directory: '/repo', promptDispatched: false, promptError: 'no queued message' });
    const result = await service.execute('session.create', { prompt: 'Check', returnResult: true }, '/repo', { contextSessionId: 'ses_parent' });

    expect(dispatchResults.register).not.toHaveBeenCalled();
    expect(result.resultDelivery.status).toBe('not-scheduled');
  });

  it('reports a failed registration instead of claiming the result is coming', async () => {
    const { service, dispatchResults } = createReturningService();
    dispatchResults.register.mockRejectedValue(new Error('disk full'));
    const result = await service.execute('session.send', { sessionId: 'ses_child', prompt: 'Again', returnResult: true }, '/repo', { contextSessionId: 'ses_parent' });

    expect(result.resultDelivery).toEqual({ status: 'not-scheduled', reason: expect.stringContaining('disk full') });
    expect(result).not.toHaveProperty('baselineAssistantMessageId');
  });

  it.each([
    ['without a calling session', { prompt: 'x', returnResult: true }, {}, 'needs a calling session'],
    ['without a prompt', { returnResult: true }, { contextSessionId: 'ses_parent' }, 'returnResult requires prompt'],
    ['combined with wait', { prompt: 'x', returnResult: true, wait: true }, { contextSessionId: 'ses_parent' }, 'cannot be combined with wait'],
  ])('refuses returnResult %s before creating anything', async (_label, input, options, message) => {
    const { service, sessionService } = createReturningService();
    await expect(service.execute('session.create', input, '/repo', options)).rejects.toThrow(message);
    expect(sessionService.create).not.toHaveBeenCalled();
  });

  it('refuses to deliver a session\'s result to itself', async () => {
    const { service, sessionService } = createReturningService();
    await expect(service.execute('session.send', { sessionId: 'ses_parent', prompt: 'x', returnResult: true }, '/repo', { contextSessionId: 'ses_parent' }))
      .rejects.toThrow('to itself');
    expect(sessionService.send).not.toHaveBeenCalled();
  });

  it('answers 503 on a server that cannot deliver results', async () => {
    const { service, sessionService } = createService();
    await expect(service.execute('session.create', { prompt: 'x', returnResult: true }, '/repo', { contextSessionId: 'ses_parent' }))
      .rejects.toMatchObject({ statusCode: 503 });
    expect(sessionService.create).not.toHaveBeenCalled();
  });

  it('refuses a returnResult that is not a boolean instead of silently skipping delivery', async () => {
    const { service, sessionService, dispatchResults } = createReturningService();
    await expect(service.execute('session.create', { prompt: 'x', returnResult: 'true' }, '/repo', { contextSessionId: 'ses_parent' }))
      .rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining('returnResult must be a boolean') });
    expect(sessionService.create).not.toHaveBeenCalled();
    expect(dispatchResults.register).not.toHaveBeenCalled();
  });

  it('accepts an explicit false returnResult as the plain dispatch path', async () => {
    const { service, sessionService, dispatchResults } = createReturningService();
    const result = await service.execute('session.create', { prompt: 'x', returnResult: false }, '/repo', { contextSessionId: 'ses_parent' });
    expect(sessionService.create).toHaveBeenCalled();
    expect(result).not.toHaveProperty('resultDelivery');
    expect(dispatchResults.register).not.toHaveBeenCalled();
  });

  it('creates an ownWork session under the calling session and brings its answer back by default', async () => {
    const { service, sessionService, dispatchResults } = createReturningService();
    const result = await service.execute('session.create', { prompt: 'Fix the parser', ownWork: true }, '/repo', { contextSessionId: 'ses_parent' });

    expect(sessionService.create).toHaveBeenCalledWith(expect.objectContaining({ prompt: 'Fix the parser' }), { operatorParentId: 'ses_parent' });
    expect(dispatchResults.register).toHaveBeenCalledWith({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 1_000,
      handoff: expect.objectContaining({ text: 'Fix the parser', directory: '/repo' }) });
    expect(result.resultDelivery.status).toBe('pending');
  });

  it('registers delegated creation even with the legacy opt-out', async () => {
    const { service, sessionService, dispatchResults } = createReturningService();
    await service.execute('session.create', { prompt: 'Fix the parser', ownWork: true, returnResult: false }, '/repo', { contextSessionId: 'ses_parent' });

    expect(sessionService.create).toHaveBeenCalledWith(expect.anything(), { operatorParentId: 'ses_parent' });
    expect(dispatchResults.register).toHaveBeenCalledOnce();
  });

  it('infers ownership and registers only own follow-ups without a flag', async () => {
    const { service, sessionService, client, dispatchResults } = createReturningService();
    const caller = { contextSessionId: 'ses_parent' };
    await service.execute('session.create', { outcome: 'Find cause', authority: 'Choose tests' }, '/repo', caller);
    expect(sessionService.create).toHaveBeenCalledWith(expect.objectContaining({ prompt: 'Outcome: Find cause\n\nYou decide: Choose tests' }),
      expect.objectContaining({ operatorParentId: 'ses_parent', authority: 'Choose tests' }));
    client.session.get.mockImplementation(async ({ sessionID }) => ({ id: sessionID, metadata: { openchamber: {
      kind: 'operator-child', parentID: sessionID === 'ses_child' ? 'ses_parent' : 'ses_other',
    } } }));
    await service.execute('session.send', { sessionId: 'ses_child', prompt: 'Again' }, '/repo', caller);
    await service.execute('session.send', { sessionId: 'ses_else', prompt: 'FYI' }, '/repo', caller);
    expect(dispatchResults.register).toHaveBeenCalledTimes(2);
  });

  it('recovers registration from the dispatched receipt without dispatching twice', async () => {
    const { service, sessionService, dispatchResults } = createReturningService();
    dispatchResults.register.mockRejectedValueOnce(new Error('busy disk'));
    const result = await service.execute('session.create', { ownWork: true, prompt: 'Run' }, '/repo', { contextSessionId: 'ses_parent' });
    expect(result.resultDelivery.status).toBe('pending');
    expect(dispatchResults.register.mock.calls[1]).toEqual(dispatchResults.register.mock.calls[0]);
    expect(sessionService.create).toHaveBeenCalledOnce();
  });

  it('leaves a session without ownWork to the user', async () => {
    const { service, sessionService, dispatchResults } = createReturningService();
    await service.execute('session.create', { prompt: 'Fix the parser' }, '/repo', { contextSessionId: 'ses_parent' });

    expect(sessionService.create).toHaveBeenCalledWith(expect.anything());
    expect(dispatchResults.register).not.toHaveBeenCalled();
  });

  it.each([
    ['without a calling session', 'session.create', { prompt: 'x', ownWork: true }, {}, 'needs a calling session'],
    ['on a send', 'session.send', { sessionId: 'ses_child', prompt: 'x', ownWork: true }, { contextSessionId: 'ses_parent' }, 'from session.send, pass returnResult: true with the prompt'],
    ['on a send to the calling session', 'session.send', { sessionId: 'ses_parent', prompt: 'x', ownWork: true }, { contextSessionId: 'ses_parent' }, 'omit both ownWork and returnResult'],
    ['on a fork', 'session.fork', { sessionId: 'ses_child', prompt: 'x', ownWork: true }, { contextSessionId: 'ses_parent' }, 'from session.fork, pass returnResult: true with the prompt'],
    ['as a string', 'session.create', { prompt: 'x', ownWork: 'true' }, { contextSessionId: 'ses_parent' }, 'ownWork must be a boolean'],
  ])('refuses ownWork %s before creating anything', async (_label, action, input, options, message) => {
    const { service, sessionService } = createReturningService();
    await expect(service.execute(action, input, '/repo', options)).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining(message) });
    expect(sessionService.create).not.toHaveBeenCalled();
    expect(sessionService.send).not.toHaveBeenCalled();
    expect(sessionService.fork).not.toHaveBeenCalled();
  });

  it('creates a lead the user asked for, with its answer still allowed back', async () => {
    const { service, sessionService, dispatchResults } = createReturningService();
    await service.execute('session.create', { prompt: 'Own the relay rewrite', lead: true, returnResult: true }, '/repo', { contextSessionId: 'ses_parent' });

    expect(sessionService.create).toHaveBeenCalledWith(expect.objectContaining({ prompt: 'Own the relay rewrite' }), { lead: true });
    expect(dispatchResults.register).toHaveBeenCalled();
  });

  it.each([
    ['with ownWork', 'session.create', { prompt: 'x', lead: true, ownWork: true }, 'create it without ownWork'],
    ['on a send', 'session.send', { sessionId: 'ses_child', prompt: 'x', lead: true }, 'Only the user turns an existing session into a lead, from its menu'],
    ['on a fork', 'session.fork', { sessionId: 'ses_child', prompt: 'x', lead: true }, 'Only the user turns an existing session into a lead, from its menu'],
    ['as a string', 'session.create', { prompt: 'x', lead: 'true' }, 'lead must be a boolean'],
  ])('refuses lead %s before creating anything', async (_label, action, input, message) => {
    const { service, sessionService } = createReturningService();
    await expect(service.execute(action, input, '/repo', { contextSessionId: 'ses_parent' })).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining(message) });
    expect(sessionService.create).not.toHaveBeenCalled();
    expect(sessionService.send).not.toHaveBeenCalled();
    expect(sessionService.fork).not.toHaveBeenCalled();
  });

  it('refuses ownWork on a direct send without advising a returnResult retry', async () => {
    const { service, sessionService } = createReturningService();
    const error = await service.execute('session.send', { sessionId: 'ses_child', prompt: 'x', ownWork: true }, '/repo').catch((caught) => caught);

    expect(error).toMatchObject({ statusCode: 400, message: 'ownWork applies only to session.create' });
    expect(sessionService.send).not.toHaveBeenCalled();
  });

  it('refuses a wait that is not a boolean', async () => {
    const { service, sessionService } = createService();
    await expect(service.execute('session.send', { sessionId: 'ses_1', prompt: 'x', wait: 'true' }, '/repo'))
      .rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining('wait must be a boolean') });
    expect(sessionService.send).not.toHaveBeenCalled();
  });
});

describe('pr.unwatch', () => {
  const URL_7 = 'https://github.com/acme/app/pull/7';
  const URL_8 = 'https://github.com/acme/app/pull/8';

  // A real pull request watch runtime behind the control service, so the
  // service's handling of `url` is checked against what the runtime does.
  const createWatching = async ({ extensionWaits } = {}) => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-control-pr-watch-'));
    const prWatch = createPrWatchRuntime({
      buildOpenCodeUrl: (fetchPath) => `http://opencode.test${fetchPath}`,
      getOpenCodeAuthHeaders: () => ({}),
      broadcastUiEvent: () => {},
      dataDir,
      fetchImpl: vi.fn(async () => new Response('{}', { status: 404 })),
    });
    prWatch.attach({
      trackedItems: { setServerInterest() {}, subscribe: () => () => {} },
      readers: {
        sourceControl: vi.fn(async ({ pulls }) => ({
          status: 'ok',
          pulls: pulls.map(({ owner, repo, number }) => ({ owner, repo, number, state: 'open', title: `PR ${number}`, headSha: 'a1', mergeableState: 'clean', checks: { state: 'pending' }, activity: 0 })),
        })),
      },
    });
    const { service } = createService({ prWatch, extensionWaits });
    const run = (action, input) => service.execute(action, input, '/repo', { contextSessionId: 'ses_agent' });
    await run('pr.watch', { url: URL_7 });
    await run('pr.watch', { url: URL_8 });
    const watched = () => prWatch.snapshot().watches.map((watch) => watch.number).sort();
    return {
      run,
      watched,
      prWatch,
      cleanup: async () => {
        prWatch.stop();
        await prWatch.flush();
        await fs.rm(dataDir, { recursive: true, force: true });
      },
    };
  };

  it.each([
    ['an empty url', ''],
    ['a whitespace-only url', '   '],
    ['a null url', null],
    ['a non-string url', 7],
    ['an address that is no pull request', 'https://example.com/x'],
  ])('refuses %s with 400 and stops nothing', async (_label, url) => {
    const { run, watched, cleanup } = await createWatching();
    try {
      await expect(run('pr.unwatch', { url })).rejects.toMatchObject({ statusCode: 400 });
      expect(watched()).toEqual([7, 8]);
    } finally {
      await cleanup();
    }
  });

  it('stops only the pull request at a valid url', async () => {
    const { run, watched, cleanup } = await createWatching();
    try {
      await expect(run('pr.unwatch', { url: URL_8 })).resolves.toMatchObject({ stopped: true, watching: [{ number: 7 }] });
      expect(watched()).toEqual([7]);
    } finally {
      await cleanup();
    }
  });

  it('stops every pull request of the session when url is omitted', async () => {
    const { run, watched, cleanup } = await createWatching();
    try {
      await expect(run('pr.unwatch', {})).resolves.toEqual({ watching: [], stopped: true });
      expect(watched()).toEqual([]);
    } finally {
      await cleanup();
    }
  });

  describe('as a wait source', () => {
    const URL_9 = 'https://github.com/acme/app/pull/9';
    const TIMER_WAIT = { waitId: 'wait_t', sessionID: 'ses_agent', source: 'timer', title: 'Timer', label: '10 min', status: 'waiting' };
    // The timer and extension side, which these tests only route to.
    const fakeExtensionWaits = () => {
      let timers = [TIMER_WAIT];
      return {
        load: vi.fn(async () => {}),
        snapshot: () => ({ revision: 1, waits: timers }),
        listWaits: vi.fn(async () => ({ waiting: timers, sources: [{ source: 'timer' }, { source: 'kit/deploy' }] })),
        startWait: vi.fn(async () => ({ waiting: TIMER_WAIT, next: 'x' })),
        stopWaits: vi.fn(async (_sessionID, waitId) => {
          const ending = timers.filter((wait) => !waitId || wait.waitId === waitId);
          timers = timers.filter((wait) => !ending.includes(wait));
          return { waiting: timers, stopped: ending.length };
        }),
      };
    };

    it('starts a pull request wait from args, from JSON text args, and from url beside them', async () => {
      const extensionWaits = fakeExtensionWaits();
      const { run, watched, cleanup } = await createWatching({ extensionWaits });
      try {
        await expect(run('wait.start', { source: 'pr', args: { url: URL_9 } })).resolves.toMatchObject({ watching: { url: URL_9, number: 9 } });
        await run('wait.start', { source: 'pr', args: JSON.stringify({ url: URL_7 }) });
        await run('wait.start', { source: ' pr ', url: URL_8 });
        await expect(run('wait.start', { source: 'pr', args: JSON.stringify({ url: URL_9, ulr: URL_8 }) }))
          .rejects.toMatchObject({ statusCode: 400, message: 'Unknown argument "ulr"; a pull request wait takes url' });
        expect(watched()).toEqual([7, 8, 9]);
        expect(extensionWaits.startWait).not.toHaveBeenCalled();
        await expect(run('wait.start', { source: 'pr', args: {} })).rejects.toMatchObject({ statusCode: 400 });
      } finally {
        await cleanup();
      }
    });

    it('renews a pull request wait under its own id, and an empty waitId replaces nothing', async () => {
      const extensionWaits = fakeExtensionWaits();
      const { run, watched, cleanup } = await createWatching({ extensionWaits });
      try {
        await run('wait.start', { source: 'pr', url: URL_8, waitId: URL_8 });
        for (const waitId of ['', null]) await run('wait.start', { source: 'pr', url: URL_9, waitId });
        expect(watched()).toEqual([7, 8, 9]);
        expect(extensionWaits.stopWaits).not.toHaveBeenCalled();
        await run('wait.start', { source: 'pr', url: URL_9, waitId: URL_7 });
        expect(watched()).toEqual([8, 9]);
      } finally {
        await cleanup();
      }
    });

    it('lists pull requests beside the timer and extension waits, with pr as a source after the timer', async () => {
      const { run, cleanup } = await createWatching({ extensionWaits: fakeExtensionWaits() });
      try {
        const listed = await run('wait.list', {});
        expect(listed.sources.map((entry) => entry.source)).toEqual(['timer', 'pr', 'kit/deploy']);
        expect(listed.waiting.map((wait) => wait.waitId)).toEqual([URL_7, URL_8, 'wait_t']);
        expect(listed.waiting[0]).toMatchObject({ source: 'pr', title: '#7 PR 7', args: { url: URL_7 }, status: 'waiting' });
      } finally {
        await cleanup();
      }
    });

    it('stops one pull request by its address and leaves every other wait', async () => {
      const extensionWaits = fakeExtensionWaits();
      const { run, watched, cleanup } = await createWatching({ extensionWaits });
      try {
        const result = await run('wait.stop', { waitId: URL_8 });
        expect(result).toMatchObject({ stopped: 1, waiting: [{ waitId: URL_7 }, { waitId: 'wait_t' }] });
        expect(watched()).toEqual([7]);
        expect(extensionWaits.stopWaits).not.toHaveBeenCalled();
        await expect(run('wait.stop', { waitId: URL_9 })).rejects.toMatchObject({ statusCode: 404 });
      } finally {
        await cleanup();
      }
    });

    it('leaves the pull request waiting when the other waits cannot be read', async () => {
      const extensionWaits = fakeExtensionWaits();
      extensionWaits.load.mockRejectedValueOnce(Object.assign(new Error('EACCES'), { status: 500 }));
      const { run, watched, cleanup } = await createWatching({ extensionWaits });
      try {
        await expect(run('wait.stop', { waitId: URL_8 })).rejects.toMatchObject({ statusCode: 500 });
        expect(watched()).toEqual([7, 8]);
      } finally {
        await cleanup();
      }
    });

    it('leaves the timer waiting when the pull request waits cannot be read', async () => {
      const extensionWaits = fakeExtensionWaits();
      const { run, prWatch, cleanup } = await createWatching({ extensionWaits });
      try {
        vi.spyOn(prWatch, 'listWaits').mockRejectedValueOnce(Object.assign(new Error('EACCES'), { status: 500 }));
        await expect(run('wait.stop', { waitId: 'wait_t' })).rejects.toMatchObject({ statusCode: 500 });
        expect(extensionWaits.stopWaits).not.toHaveBeenCalled();
      } finally {
        await cleanup();
      }
    });

    it('stops a timer by its id and leaves the pull requests', async () => {
      const { run, watched, cleanup } = await createWatching({ extensionWaits: fakeExtensionWaits() });
      try {
        await expect(run('wait.stop', { waitId: 'wait_t' })).resolves.toMatchObject({ stopped: 1, waiting: [{ waitId: URL_7 }, { waitId: URL_8 }] });
        expect(watched()).toEqual([7, 8]);
      } finally {
        await cleanup();
      }
    });

    it('stops every wait of the session, pull requests included, only with all:true', async () => {
      const { run, watched, cleanup } = await createWatching({ extensionWaits: fakeExtensionWaits() });
      try {
        await expect(run('wait.stop', {})).rejects.toThrow(/wait_t.*pull\/7.*pull\/8.*all:true/);
        await expect(run('wait.stop', { all: true })).resolves.toEqual({ waiting: [], stopped: 3 });
        expect(watched()).toEqual([]);
      } finally {
        await cleanup();
      }
    });
  });
});

describe('render.page with share', () => {
  const page = '<!doctype html><p>Pick</p><img src="https://example.com/a.png">';
  const call = { contextSessionId: 'ses_1', contextCallId: 'call_1' };
  const savedEnv = { mode: process.env.OPENCHAMBER_ENTERPRISE_MODE, relay: process.env.OPENCHAMBER_RELAY_URL };
  const tempDirs = [];
  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
  });

  const restoreEnv = () => {
    process.env.OPENCHAMBER_ENTERPRISE_MODE = savedEnv.mode ?? '';
    process.env.OPENCHAMBER_RELAY_URL = savedEnv.relay ?? '';
  };

  const createShareService = async () => {
    const { createSharePagesRuntime } = await import('../share-pages/runtime.js');
    const { createSharePageStore } = await import('../share-pages/store.js');
    const { isSharingAvailable } = await import('../share-pages/relay-client.js');
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-control-share-'));
    tempDirs.push(dataDir);
    const crypto = await import('node:crypto');
    const sharePages = createSharePagesRuntime({
      crypto,
      store: createSharePageStore({ fsPromises: fs, path, dataDir }),
      relay: { create: vi.fn(), states: vi.fn(async () => []), close: vi.fn() },
      postSynthetic: vi.fn(),
      isAvailable: isSharingAvailable,
      isRelayBaseAllowed: () => true,
      resolveRelayBase: async () => 'https://relay.test',
      setIntervalImpl: () => ({ unref() {} }),
    });
    return { ...createService({ sharePages }), sharePages, dataDir };
  };

  it('makes the group and tells the agent without a link or PIN, outside enterprise mode', async () => {
    process.env.OPENCHAMBER_ENTERPRISE_MODE = '';
    try {
      const { service, sharePages, dataDir } = await createShareService();
      const result = await service.execute('render.page', { html: page, title: 'Schema', share: { recipients: ['Yulia', 'Denis'] } }, '/repo', call);

      expect(result).toMatchObject({ title: 'Schema', shared: { recipients: [
        { label: 'Yulia', status: 'preparing' }, { label: 'Denis', status: 'preparing' },
      ] } });
      expect(Date.parse(result.shared.expiresAt)).toBeGreaterThan(Date.now());
      expect(result.note).toContain('https images');
      const group = await sharePages.getGroup('ses_1', 'call_1');
      expect(group.recipients.map(({ status }) => status)).toEqual(['preparing', 'preparing']);
      const stored = JSON.parse(await fs.readFile(path.join(dataDir, 'share-pages', `${(await import('../share-pages/store.js')).shareGroupId(await import('node:crypto'), 'ses_1', 'call_1')}.json`), 'utf8'));
      for (const recipient of stored.recipients) {
        expect(JSON.stringify(result)).not.toContain(recipient.pin);
        expect(JSON.stringify(result)).not.toContain(recipient.linkKey);
      }
    } finally {
      restoreEnv();
    }
  });

  it('refuses share and awaitAnswer together', async () => {
    const { service } = await createShareService();
    await expect(service.execute('render.page', { html: page, title: 'T', awaitAnswer: true, share: { recipients: ['Yulia'] } }, '/repo', call))
      .rejects.toMatchObject({ statusCode: 400 });
  });

  it('refuses share and answerLater together', async () => {
    const { service, sharePages } = await createShareService();
    await expect(service.execute('render.page', { html: page, title: 'T', answerLater: true, share: { recipients: ['Yulia'] } }, '/repo', call))
      .rejects.toMatchObject({ statusCode: 400 });
    await expect(sharePages.getGroup('ses_1', 'call_1')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('refuses share in enterprise mode without a pinned relay, and allows it with one', async () => {
    process.env.OPENCHAMBER_ENTERPRISE_MODE = '1';
    process.env.OPENCHAMBER_RELAY_URL = '';
    try {
      const { service } = await createShareService();
      await expect(service.execute('render.page', { html: page, title: 'T', share: { recipients: ['Yulia'] } }, '/repo', call))
        .rejects.toMatchObject({ statusCode: 403, code: 'enterprise_mode' });

      process.env.OPENCHAMBER_RELAY_URL = 'wss://relay.acme.test/ws';
      const result = await service.execute('render.page', { html: page, title: 'T', share: { recipients: ['Yulia'] } }, '/repo', call);
      expect(result.shared.recipients).toEqual([{ label: 'Yulia', status: 'preparing' }]);
    } finally {
      restoreEnv();
    }
  });
});

describe('browser actions by ref, keys, dialogs and waits', () => {
  it('passes a ref, a drop target, a key, a dialog answer and a capped wait to the browser', async () => {
    const request = vi.fn(async () => ({ ok: true }));
    const { service } = createService({ browserControl: { request } });

    await service.execute('browser.click', { ref: 'e12' }, '/repo');
    expect(request).toHaveBeenLastCalledWith('browser.click', { ref: 'e12' }, expect.anything());
    await service.execute('browser.drag', { ref: 'e1', to: 'e2' }, '/repo');
    expect(request).toHaveBeenLastCalledWith('browser.drag', { ref: 'e1', to: 'e2' }, expect.anything());
    await service.execute('browser.press', { key: 'Shift+Tab' }, '/repo');
    expect(request).toHaveBeenLastCalledWith('browser.press', { key: 'Shift+Tab' }, expect.anything());
    await service.execute('browser.dialog', { accept: false }, '/repo');
    expect(request).toHaveBeenLastCalledWith('browser.dialog', { accept: false }, expect.anything());
    await service.execute('browser.click', { ref: 'e4', dialog: 'accept' }, '/repo');
    expect(request).toHaveBeenLastCalledWith('browser.click', { ref: 'e4', dialog: 'accept' }, expect.anything());
    await expect(service.execute('browser.click', { ref: 'e4', dialog: 'yes' }, '/repo')).rejects.toThrow('dialog must be accept or dismiss');
    await service.execute('browser.wait', { text: 'Saved', timeoutMs: 60_000 }, '/repo');
    expect(request).toHaveBeenLastCalledWith('browser.wait', { text: 'Saved', timeoutMs: 15_000 }, expect.anything());
  });

  it.each([
    ['browser.hover', {}, 'browser.hover requires ref, selector or text'],
    ['browser.drag', { ref: 'e1' }, 'browser.drag requires to or toSelector'],
    ['browser.press', {}, 'key is required'],
    ['browser.dialog', {}, 'accept is required'],
    ['browser.wait', {}, 'browser.wait requires ref or selector'],
    ['browser.click', { ref: 'e1; drop' }, 'ref must be a ref from browser.snapshot'],
  ])('refuses %s without what it needs, before contacting the browser', async (action, input, message) => {
    const request = vi.fn(async () => ({ ok: true }));
    const { service } = createService({ browserControl: { request } });

    await expect(service.execute(action, input, '/repo')).rejects.toThrow(message);
    expect(request).not.toHaveBeenCalled();
  });
});

describe('browser upload', () => {
  const uploadFixture = async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-upload-'));
    const project = path.join(root, 'project');
    const outside = path.join(root, 'outside');
    await fs.mkdir(project);
    await fs.mkdir(outside);
    await fs.writeFile(path.join(project, 'avatar.png'), 'png');
    await fs.writeFile(path.join(outside, 'id_rsa'), 'secret');
    await fs.symlink(path.join(outside, 'id_rsa'), path.join(project, 'link'));
    const put = vi.fn((files) => ({ token: 't', files: files.map(({ name, size }) => ({ name, size })) }));
    const request = vi.fn(async () => ({ uploaded: 1 }));
    const { service } = createService({ browserControl: { request }, browserUploads: { put } });
    return { root, project, outside, put, request, service };
  };

  it('holds a file of the session folder and sends the browser its token', async () => {
    const { root, project, put, request, service } = await uploadFixture();
    try {
      await service.execute('browser.upload', { ref: 'e3', paths: ['avatar.png'] }, project);
      expect(put).toHaveBeenCalledWith([{ name: 'avatar.png', path: await fs.realpath(path.join(project, 'avatar.png')), size: 3, bytes: Buffer.from('png') }]);
      expect(request).toHaveBeenCalledWith('browser.upload', { ref: 'e3', upload: { token: 't', files: [{ name: 'avatar.png', size: 3 }] } }, expect.anything());
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('refuses a file outside the session folder, also through a symlink, and ignores a directory the caller names', async () => {
    const { root, project, outside, request, service } = await uploadFixture();
    try {
      await expect(service.execute('browser.upload', { ref: 'e3', paths: [path.join(outside, 'id_rsa')] }, project)).rejects.toThrow('outside this session\'s folder');
      await expect(service.execute('browser.upload', { ref: 'e3', paths: ['link'] }, project)).rejects.toThrow('outside this session\'s folder');
      await expect(service.execute('browser.upload', { ref: 'e3', paths: ['id_rsa'], directory: outside }, project)).rejects.toThrow('does not exist');
      expect(request).not.toHaveBeenCalled();
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
