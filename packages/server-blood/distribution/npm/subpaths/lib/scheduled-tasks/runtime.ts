import { stat } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { OpenCode, isCommandNotFoundError } from '@opencode/client';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/scheduled-tasks/runtime.js';
import type { ScheduledTask as Task, ScheduledWorktreeCleanup as Cleanup, ScheduledTaskStatePatch as Patch } from '../projects/contracts.js';
import { DateTime } from '../shared/luxon.js';
import { controlErrorFields } from '../openchamber-control/error.js';
import { assertOpenCodeApiResponse } from '../opencode/prompt-response.js';
import { AUTO_MODEL_REF, isAutoModel } from '../routing/defaults.js';
import { createSessionGoal, buildGoalIntroText } from '../session-goal/create.js';
import { expandSnippets } from '../snippets/snippets.js';
import { createFolderWait } from './folder-wait.js';
import { createOnceDelivery, type AdmissionClaim } from './once-delivery.js';
import { createTaskTimers, buildTaskKey as key } from './task-timers.js';
import { createRunNow } from './run-now.js';
import { createExistingSessionTasks } from './existing-session.js';
import { createRunningTaskRecovery } from './running-recovery.js';
import { createSessionRunWait } from './session-run-wait.js';
import { readProcessInstance as processInstance } from './process-instance.js';
import { readProjectLoops } from './loops.js';
import { createNewSessionCheck, withCheckContext, TaskCheckSkipped } from './run-check.js';
import { assertAgentAvailable, resolveRunSelection } from './session-defaults.js';
import type { MayStart } from '../../../contracts/lib/scheduled-tasks/start-guard.js';
import { assertMayStart } from './start-guard.js';
import { computeNextRunAt, imminentFutureRunAt, unstartedRunAt, sameSchedule } from './next-run.js';
import type { ScheduledWorktree } from './worktree-bridge.js';
export type { ScheduledTasksDependencies, ScheduledTaskRunResult } from '../../../contracts/lib/scheduled-tasks/runtime.js';

type Result = API.ScheduledTaskRunResult;
type Runtime = ReturnType<typeof API.createScheduledTasksRuntime>;
type Client = ReturnType<typeof OpenCode.make>;
type Selection = Awaited<ReturnType<typeof resolveRunSelection>>;
type Work = { project: string; task: string; due: number; armed?: Task };
type Pool = { projects: Map<string, Map<string, Task>>; queued: Set<string>; running: Set<string>; counts: Map<string, number>; queue: Work[]; total: number; globalLimit: number; projectLimit: number; key: typeof key };
type Timing = { folder: ReturnType<typeof createFolderWait>; once: ReturnType<typeof createOnceDelivery>; computeNextRunAt: typeof computeNextRunAt; imminentFutureRunAt: typeof imminentFutureRunAt; unstartedRunAt: typeof unstartedRunAt };
type Owners = Map<number, Promise<string | null>>;
type Check = ReturnType<typeof createNewSessionCheck>;
type Reason = 'manual' | 'scheduled';
type Owner = Task['state']['runningOwner'];
const stamp = (value: number, zone: string) => DateTime.fromMillis(value, { zone: zone || DateTime.local().zoneName }).toFormat('yyyy-LL-dd HH:mm');
const title = binding<(task: Parameters<typeof API.formatScheduledSessionTitle>[0], ms: number, format: typeof stamp) => string>('mqSchedule.title');
export const formatScheduledSessionTitle: typeof API.formatScheduledSessionTitle = (task, ms = Date.now()) => title(task, ms, stamp);
export const parseScheduledCommandPrompt = binding<typeof API.parseScheduledCommandPrompt>('mqSchedule.commandPrompt');
const sessionInput = binding<(title: string, dir: string, model: Selection, auto: boolean) => NonNullable<Parameters<Client['session']['create']>[0]>>('mqSchedule.sessionInput');
const statusOf = binding<(state: Pool, pending: number) => ReturnType<Runtime['getStatus']>>('mqSchedule.status');
const adjust = binding<(state: Pool, project: string, delta: number) => void>('mqSchedule.slot');
const available = binding<(state: Pool, project: string) => boolean>('mqSchedule.capacity');
const enqueue = binding<(state: Pool, project: string, task: string, due: number, armed?: Task) => void>('mqSchedule.scheduleQueue');
const dequeue = binding<(state: Pool) => Work | null>('mqSchedule.dequeue');
const schedule = binding<(deps: Timing, task: Task, armed: boolean, now: number) => Patch & { nextRunAt: number | undefined }>('mqSchedule.schedulePatch');
const refresh = binding<(stored: Task, task: Task, same: typeof sameSchedule, armed: boolean) => boolean | null>('mqSchedule.refreshPatch');
const claimable = binding<(candidate: Task, task: Task | null, due: number, same: typeof sameSchedule) => boolean>('mqSchedule.claimable');
const occurrence = binding<(due: number, now: number, owner: Owner, next: number | null) => Patch>('mqSchedule.occurrence');
const finite = (n: number | null | undefined): n is number => Number.isFinite(n);
const message = (error: Parameters<typeof controlErrorFields>[0]) => String(error instanceof Error ? error.message || error : error ?? 'Unknown error').trim().slice(0, 2000) || 'Unknown error';
const skip = (): Result => ({ ok: false, skipped: true });
async function identity(path: string) {
  try { const file = await stat(path, { bigint: true }); return file.isDirectory() ? `${file.dev}:${file.ino}` : null; }
  catch (error) {
    const code = controlErrorFields(error)?.code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return null;
    throw error;
  }
}
async function bounded<T>(pending: Promise<T>, budget: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('scheduled task run timed out')), budget); });
  try { return await Promise.race([pending, timeout]); } finally { clearTimeout(timer); }
}

export const createScheduledTasksRuntime: typeof API.createScheduledTasksRuntime = deps => {
  const { projectConfigRuntime: store, chatsScope: chats, listProjects, messageQueueRuntime, buildOpenCodeUrl, getOpenCodeAuthHeaders,
    readProcessInstance = processInstance, readWorktreeIdentity = identity, readSessionMetadata, cleanupPause = signal => delay(5000, undefined, { signal, ref: false }),
    waitForOpenCodeReady, emitTaskRunEvent, logger = console, maxRunDurationMs = 1800000, runCheckCommand = null,
    resolveAutoSelection, readSessionDefaults, isGitRepository, createTaskWorktree, removeTaskWorktree, setSessionAutoAccept } = deps;
  const origin = () => new URL(buildOpenCodeUrl('/api/info', '')).origin;
  function clientFor(directory: string) {
    return OpenCode.make({ baseUrl: origin(), headers: { ...getOpenCodeAuthHeaders(), ...directory && { 'x-opencode-directory': encodeURIComponent(directory) } },
      fetch: async (...args) => { const response = await fetch(...args); assertOpenCodeApiResponse(response); return response; } });
  }
  async function approved(project: string, task: Task) {
    if (task.loopFile && task.execution.check && !await store.isLoopCheckApproved?.(project, task.loopFile, task.execution.check)) {
      throw new Error('Approve this loop on this machine before its check can run');
    }
  }
  const existing = messageQueueRuntime ? createExistingSessionTasks({ ...deps, messageQueueRuntime, createClient: clientFor, assertCheckAllowed: approved }) : null;
  const projects = new Map<string, Map<string, Task>>();
  const paths = new Map<string, string>();
  const queued = new Set<string>();
  const running = new Set<string>();
  const cleanups = new Map<string, AbortController>();
  const queue: Work[] = [];
  const pool = { projects, key, queued, running, counts: new Map<string, number>(), total: 0, queue,
    globalLimit: deps.maxGlobalConcurrency ?? 4, projectLimit: deps.maxProjectConcurrency ?? 2 };
  let started = false;
  const taskOf = (project: string, id: string) => projects.get(project)?.get(id);
  function remember(project: string, task: Task | null) { if (task) projects.get(project)?.set(task.id, task); }
  const timers = createTaskTimers(() => started, taskOf, fire);
  const dueMsOf = (task: Task) => computeNextRunAt(task, 0);
  const folder = createFolderWait({ store, dueMsOf, folderOf: async id => id === chats?.id ? null : pathOf(id),
    isUnreachable: deps.isFolderUnreachable, recheckMs: deps.folderRecheckMs });
  const emitQueued = (projectID: string, taskID: string) => emitTaskRunEvent?.({ projectID, taskID, ranAt: Date.now(), status: 'queued' });
  const once = createOnceDelivery({ store, dueMsOf, ...deps.sendRetry, taskOf, arm: timers.armWait,
    disarm: (project, id) => timers.clearTimerForKey(key(project, id)), run: fire, remember,
    cancelQueued: (project, id) => existing?.cancel(project, id), emitQueued, warn: (...args) => logger.warn?.(...args) });
  const recovery = createRunningTaskRecovery({ store, readProcessInstance, maxRunDurationMs, logger,
    isRunningLocally: (project, id) => running.has(key(project, id)), remember });
  const timing = { folder, once, computeNextRunAt, imminentFutureRunAt, unstartedRunAt };
  const pending = (task: Task) => folder.pendingFor(task) ?? once.pendingFor(task);
  function reset(project: string) {
    for (const id of projects.get(project)?.keys() ?? []) {
      timers.clearTimerForKey(key(project, id));
      queued.delete(key(project, id));
    }
  }
  async function scopes() {
    const rows = await listProjects();
    return chats && !rows.some(p => p?.id === chats.id) ? [...rows, { id: chats.id, path: chats.root }] : rows;
  }
  async function pathOf(id: string) {
    if (!paths.has(id)) {
      try {
        const path = (await scopes()).find(p => p?.id === id && p.path)?.path;
        if (path) paths.set(id, path);
      } catch { return null; }
    }
    return paths.get(id) || null;
  }
  async function syncProject(id: string, owners: Owners = new Map()) {
    const path = await pathOf(id);
    const loops = path && id !== chats?.id ? await readProjectLoops(path, logger) : null;
    const tasks = loops ? await store.reconcileLoopTasks(id, loops) : await store.listScheduledTasks(id);
    const now = Date.now();
    const armed = new Set(tasks.filter(t => timers.isArmed(id, t)).map(t => t.id));
    reset(id);
    projects.set(id, new Map(tasks.map(t => [t.id, t])));
    const result: Task[] = [];
    for (const original of tasks) {
      const task = await recovery.reconcile(id, original, now, owners);
      const active = armed.has(original.id);
      const patch = schedule(timing, task, active, now);
      const { task: saved } = await store.updateScheduledTaskState(id, task.id, patch, stored => {
        const rearm = refresh(stored, task, sameSchedule, active);
        return rearm === null ? patch : schedule(timing, stored, rearm, Date.now());
      });
      if (!saved) { result.push(task); continue; }
      remember(id, saved);
      const due = folder.pendingFor(saved);
      if (due !== null) waitForFolder(id, task.id, due, 0);
      else if (!once.resume(id, saved) && saved.enabled && finite(saved.state.nextRunAt)) timers.scheduleTask(id, saved.id, saved.state.nextRunAt);
      result.push(original.loopApproval ? { ...saved, loopApproval: original.loopApproval } : saved);
    }
    return result;
  }
  async function syncAllProjects() {
    const owners: Owners = new Map();
    const rows = await scopes();
    paths.clear();
    for (const row of rows) if (row?.id && row.path) paths.set(row.id, row.path);
    for (const id of projects.keys()) if (!paths.has(id)) { reset(id); projects.delete(id); }
    for (const projectID of [...paths.keys()]) {
      try { await syncProject(projectID, owners); }
      catch (error) { logger.warn?.('[ScheduledTasks] failed to sync project', { projectID, error: controlErrorFields(error)?.message ?? String(error) }); }
    }
  }
  function reserve(project: string) {
    adjust(pool, project, 1);
    let held = true;
    return () => { if (held) { held = false; adjust(pool, project, -1); } };
  }
  function fire(project: string, task: string, due: number, armed?: Task) {
    enqueue(pool, project, task, due, armed);
    pump();
  }
  function pump() {
    while (started) {
      const work = dequeue(pool);
      if (!work) return;
      const { project, task, due, armed } = work;
      const release = taskOf(project, task)?.targetSessionId ? undefined : reserve(project);
      void runTask(project, task, 'scheduled', due, undefined, armed, false, release)
        .catch(error => logger.warn?.('[ScheduledTasks] queued run rejected', { projectID: project, taskID: task, reason: 'scheduled', error: message(error) }))
        .finally(() => { release?.(); pump(); });
    }
  }
  function waitForFolder(project: string, id: string, due: number, ms = folder.recheckMs) {
    const valid = () => { const row = taskOf(project, id); return row && folder.pendingFor(row) === due; };
    timers.armWait(project, id, ms, async () => {
      if (!valid()) return;
      const offline = await folder.offlineFolder(project);
      if (!valid()) return;
      if (offline || !available(pool, project)) waitForFolder(project, id, due);
      else fire(project, id, due);
    });
  }
  async function defer(project: string, task: Task, due: number, claimed = false): Promise<Result> {
    const result = await folder.wait(project, task, due, { claimed });
    if (!result.task || !result.updated) return skip();
    remember(project, result.task);
    waitForFolder(project, task.id, due);
    emitQueued(project, task.id);
    return { ok: false, error: result.task.state.lastError, statusCode: 503, task: result.task };
  }
  function armSaved(project: string, task: Task) {
    remember(project, task);
    if (pending(task) !== null) timers.clearOccurrence(key(project, task.id));
    else timers.scheduleTask(project, task.id, task.enabled ? task.state.nextRunAt : undefined, task);
  }
  function follow(project: string, task: Task, due?: number) {
    remember(project, task);
    if (pending(task) !== null) return;
    const patch = schedule(timing, task, finite(due) && task.state.nextRunAt === due, Date.now());
    timers.scheduleTask(project, task.id, patch.nextRunAt, task);
  }
  async function reschedule(project: string, task: Task) {
    const next = computeNextRunAt(task, Date.now());
    if (!finite(next)) return;
    const patch = { nextRunAt: next };
    try {
      const result = await store.updateScheduledTaskState(project, task.id, patch, stored => stored.enabled && sameSchedule(stored, task) ? patch : schedule(timing, stored, false, Date.now()));
      if (result.task) armSaved(project, result.task);
    } catch (error) {
      logger.warn?.('[ScheduledTasks] next run state write failed', { projectID: project, taskID: task.id, error: message(error) });
      timers.scheduleTask(project, task.id, next, task);
    }
  }
  const wait = createSessionRunWait({ readWorktreeIdentity, readSessionMetadata, cleanupPause });
  function cleanup(record: Cleanup) {
    const { sessionID, projectID, worktreeDirectory, directoryIdentity } = record;
    if (cleanups.has(sessionID)) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(maxRunDurationMs)]);
    cleanups.set(sessionID, controller);
    const matches = async () => await readWorktreeIdentity(worktreeDirectory) === directoryIdentity;
    async function finish() {
      let remove = record.phase === 'removing';
      if (await matches()) {
        if (waitForOpenCodeReady) await waitForOpenCodeReady(10000, 250);
        remove = await wait({ client: clientFor(worktreeDirectory), record, baseUrl: origin(), authHeaders: getOpenCodeAuthHeaders(), signal });
      }
      signal.throwIfAborted();
      await store.finishScheduledWorktreeCleanup(projectID, sessionID, remove ? async (row, resuming) => {
        const same = await readWorktreeIdentity(row.worktreeDirectory) === row.directoryIdentity;
        signal.throwIfAborted();
        if (!same && !resuming) return;
        if (!removeTaskWorktree) throw new TypeError('removeTaskWorktree is not a function');
        return removeTaskWorktree({ projectDirectory: row.projectDirectory, worktreeDirectory: row.worktreeDirectory,
          branch: row.branch, deleteLocalBranch: true, ...!same && { removeDirectory: false } });
      } : null, { signal });
    }
    void finish().catch(async error => {
      if (controller.signal.aborted) return;
      try { if (!await matches() && await store.finishScheduledWorktreeCleanup(projectID, sessionID, null, { signal })) return; }
      catch { void 0; }
      logger.warn?.('[ScheduledTasks] failed to clean up the isolated worktree', { projectID, sessionID, worktree: worktreeDirectory,
        reason: signal.aborted ? 'cleanup-wait-budget-exceeded' : 'cleanup-failed',
        error: signal.aborted ? controlErrorFields(signal.reason)?.message ?? 'Cleanup wait timed out' : controlErrorFields(error)?.message ?? error });
    }).finally(() => { if (cleanups.get(sessionID) === controller) cleanups.delete(sessionID); });
  }
  async function isolate(projectID: string, task: Task, projectDirectory: string) {
    let git;
    try { git = await isGitRepository?.(projectDirectory); }
    catch (error) { throw new Error(`failed to check whether the project is a git repository: ${controlErrorFields(error)?.message || error}`); }
    if (!createTaskWorktree) throw new Error('failed to create isolated worktree: worktree creation is unavailable');
    let tree;
    try { if (git !== false) tree = await createTaskWorktree({ projectDirectory, baseBranch: task.baseBranch || undefined }); }
    catch (error) { throw new Error(`failed to create isolated worktree: ${controlErrorFields(error)?.message || error}`); }
    if (!tree) logger.warn?.('[ScheduledTasks] isolated run fell back to the project directory', { projectID, taskID: task.id,
      reason: git === false ? 'project is not a git repository' : 'worktree creation returned no worktree' });
    return tree ?? null;
  }
  async function saveCleanup(projectID: string, projectDirectory: string, sessionID: string, tree: ScheduledWorktree, startedAt: number) {
    const directoryIdentity = await readWorktreeIdentity(tree.directory);
    if (!directoryIdentity) throw new Error('Run worktree no longer exists');
    const ownerInstance = await readProcessInstance(process.pid);
    if (!ownerInstance) throw new Error('Cannot identify the worktree cleanup owner');
    return store.saveScheduledWorktreeCleanup(projectID, { projectDirectory, worktreeDirectory: tree.directory, sessionID,
      branch: tree.branch ?? null, startedAt, directoryIdentity, ownerPID: process.pid, ownerInstance, phase: 'waiting' });
  }
  async function prompt(client: Client, sessionID: string, directory: string, task: Task, text: () => string, mayStart?: MayStart) {
    await (deps.sessionKnowledgeRuntime ? deps.sessionKnowledgeRuntime.sync(sessionID, directory, '') : Promise.resolve(false));
    if (task.execution.goalEnabled) await client.session.synthetic({ sessionID, text: buildGoalIntroText(task.execution.goalTokenBudget), resume: false });
    const expanded = text();
    const command = parseScheduledCommandPrompt(task.execution.prompt);
    await assertMayStart(mayStart);
    if (command) {
      try { await client.session.command({ sessionID, name: command.command, text: command.arguments }); return; }
      catch (error) {
        if (!isCommandNotFoundError(error)) throw error;
        logger.warn?.('[scheduled-tasks] scheduled command is not registered; sending the prompt as plain text', { taskID: task.id, command: command.command, directory });
        await client.session.synthetic({ sessionID, description: 'Scheduled command fallback', resume: false,
          text: `Scheduled command "/${command.command}" was not registered in this project after plugin activation. The original prompt is being sent as plain text; the command's side effects did not run.` });
        await assertMayStart(mayStart);
      }
    }
    await client.session.prompt({ sessionID, text: expanded });
  }
  async function execute(projectID: string, task: Task, check: Check, created: (id: string, tree: ScheduledWorktree | null) => Promise<void>, mayStart?: MayStart) {
    const startedAt = Date.now();
    const name = formatScheduledSessionTitle(task, startedAt);
    const path = paths.get(projectID);
    if (!path) throw new Error('project path is unavailable');
    if (deps.isTrustedDirectory && !await deps.isTrustedDirectory(path)) throw new Error('Trust the task project on this machine before running it');
    await approved(projectID, task);
    await assertMayStart(mayStart);
    const context = await check.run(task, path);
    if (waitForOpenCodeReady) await waitForOpenCodeReady(10000, 250);
    const chat = chats?.id === projectID ? chats : null;
    const tree = !chat && task.runInWorktree === true ? await isolate(projectID, task, path) : null;
    const directory = chat ? await chat.createChatDirectory(new Date(startedAt)) : tree?.directory ?? path;
    const client = clientFor(directory);
    const text = () => withCheckContext(expandSnippets(task.execution.prompt, directory), context);
    let selection: Selection;
    let automatic: boolean;
    let sessionID: string;
    let record: Cleanup | undefined;
    try {
      if (directory !== path && deps.isTrustedDirectory && !await deps.isTrustedDirectory(directory)) throw new Error('Trust the scheduled run folder on this machine');
      selection = await resolveRunSelection(task.execution, client, readSessionDefaults ? catalog => readSessionDefaults(projectID, catalog) : null, logger);
      automatic = isAutoModel(selection);
      if (automatic && !resolveAutoSelection) throw new Error('Auto routing is not available on this server. Choose a model.');
      if (!automatic) await assertAgentAvailable(client, selection.agent);
      const input = sessionInput(name, directory, selection, automatic);
      await assertMayStart(mayStart);
      const session = await client.session.create(input);
      if (!session?.id) throw new Error('failed to create session');
      sessionID = session.id;
      if (tree && task.cleanupWorktree !== false) record = await saveCleanup(projectID, path, sessionID, tree, startedAt);
    } catch (error) {
      if (chat) await chat.discardChatDirectory(directory);
      if (tree) await removeTaskWorktree?.({ projectDirectory: path, worktreeDirectory: directory, branch: tree.branch, deleteLocalBranch: true })
        .catch(cause => logger.warn?.("[ScheduledTasks] failed to clean up the failed run's worktree", { projectID, taskID: task.id, worktree: directory, error: controlErrorFields(cause)?.message ?? cause }));
      throw error;
    }
    try {
      await created(sessionID, tree);
      try { emitTaskRunEvent?.({ projectID, taskID: task.id, ranAt: startedAt, status: 'running', sessionID }); } catch { void 0; }
      if (task.execution.permissionAutoAccept && setSessionAutoAccept) {
        try { await setSessionAutoAccept(sessionID, true, directory); }
        catch (error) { logger.warn?.('[scheduled-tasks] failed to enable permission auto-accept for session', sessionID, controlErrorFields(error)?.message ?? error); }
      }
      if (automatic && resolveAutoSelection) {
        const routed = await resolveAutoSelection({ sessionId: sessionID, directory, model: AUTO_MODEL_REF, agent: selection.agent, requestText: text() });
        if (!routed) throw new TypeError("Cannot read properties of null (reading 'model')");
        await assertAgentAvailable(client, routed.agent || selection.agent);
        await client.session.switchModel({ sessionID, model: routed.model });
        if (routed.agent && routed.agent !== selection.agent) await client.session.switchAgent({ sessionID, agent: routed.agent });
        selection = { ...selection, providerID: routed.model.providerID, modelID: routed.model.id };
      }
      await assertMayStart(mayStart);
      if (task.execution.goalEnabled) await createSessionGoal({ persistSessionGoal: deps.persistSessionGoal ?? null, sessionID, directory,
        objective: text(), tokenBudget: task.execution.goalTokenBudget, providerID: selection.providerID ?? undefined, modelID: selection.modelID ?? undefined,
        onWarning: (warning, cause) => console.warn(`[scheduled-tasks] ${warning}:`, controlErrorFields(cause)?.message || cause) });
      await prompt(client, sessionID, directory, task, text, mayStart);
      return { sessionID, directory, durationMs: Math.max(0, Date.now() - startedAt), tree };
    } finally { if (record && started) cleanup(record); }
  }
  async function runTask(project: string, id: string, reason: Reason, due?: number, mayStart?: MayStart, armed?: Task, restore = false, release?: () => void): Promise<Result> {
    const task = taskOf(project, id);
    if (armed && task && (!sameSchedule(armed, task) || once.pendingFor(task) !== null)) {
      if (!timers.has(key(project, id))) follow(project, task, due);
      return skip();
    }
    if (!task || running.has(key(project, id))) return dispatch(project, id, reason, due, mayStart, restore);
    const waiting = pending(task);
    if (reason === 'manual' && waiting === null) return dispatch(project, id, reason, undefined, mayStart, restore);
    const time = waiting ?? due;
    if (task.schedule.kind === 'once') {
      if (finite(time) && await folder.offlineFolder(project)) return defer(project, task, time);
      const current = taskOf(project, id);
      if (!current || !sameSchedule(current, task)) return skip();
    }
    return dispatch(project, id, 'scheduled', time, undefined, restore, release);
  }
  async function dispatch(project: string, id: string, reason: Reason, due: number | undefined, mayStart: MayStart | undefined, restore: boolean, release?: () => void): Promise<Result> {
    const task = taskOf(project, id);
    const scheduled = reason === 'scheduled';
    if (!task || (scheduled && !task.enabled)) return skip();
    const single = scheduled && task.schedule.kind === 'once' && finite(due);
    if (single && dueMsOf(task) !== due) return skip();
    if (task.targetSessionId) {
      const sessions = existing;
      if (!sessions) return { ok: false, error: 'Existing-session scheduling is unavailable', statusCode: 503 };
      const changed = (row: Task) => !row.enabled || !sameSchedule(row, task) || row.targetSessionId !== task.targetSessionId;
      const admit = async (claim: AdmissionClaim): Promise<Result> => {
        const result = await sessions.run(project, task, reason, due, claim, mayStart, restore);
        if (scheduled && result.task && changed(result.task)) follow(project, result.task, due);
        return result;
      };
      if (single) return once.attempt(project, task, due, admit, async () => await folder.offlineFolder(project) ? defer(project, task, due, true) : null);
      const next = computeNextRunAt(task, Math.max(Date.now(), (due ?? 0) + 1));
      const result = await admit({ nextRunAt: next ?? undefined });
      if (scheduled && (!result.task || !changed(result.task))) {
        if (finite(next) && next > Date.now()) timers.scheduleTask(project, id, next, task);
        else await reschedule(project, task);
      }
      return result;
    }
    const lock = key(project, id);
    if (running.has(lock)) return { ok: false, running: true };
    running.add(lock);
    const done = release ?? reserve(project);
    try {
      const now = Date.now();
      const owner = await recovery.readOwnOwner();
      if (scheduled) {
        if (!finite(due)) return { ...skip(), reason: 'missing-scheduled-for' };
        const rejected = await claim(project, task, due, now, owner);
        if (rejected) return rejected;
      } else {
        try { if (!await recovery.claimManualStart(project, task, now, owner)) return skip(); }
        catch (error) {
          logger.warn?.('[ScheduledTasks] manual start state write failed', { projectID: project, taskID: id, error: message(error) });
          return { ok: false, error: message(error), reason: 'start-state-failed' };
        }
      }
      return await complete(project, task, now, reason, due, mayStart);
    } finally { running.delete(lock); done(); }
  }
  async function claim(projectID: string, task: Task, due: number, now: number, owner: Owner) {
    const taskID = task.id;
    const from = Math.max(now, due + 1);
    const state = occurrence(due, now, owner, computeNextRunAt(task, from));
    let saved;
    try { saved = await store.updateScheduledTaskStateIf(projectID, taskID, row => claimable(row, task, due, sameSchedule), state); }
    catch (error) {
      const reason = message(error);
      logger.warn?.('[ScheduledTasks] occurrence claim failed', { projectID, taskID, error: reason });
      timers.rearmFromTaskOrCompute(projectID, taskID, task, from);
      const failure = { lastStatus: 'error' as const, lastError: `Scheduled claim failed: ${reason}`, updatedAt: Date.now() } satisfies Patch;
      try {
        const result = await store.updateScheduledTaskStateIf(projectID, taskID, row => claimable(row, null, due, sameSchedule), failure);
        remember(projectID, result.task);
      } catch { remember(projectID, { ...task, state: { ...task.state, ...failure } }); }
      return { ...skip(), reason: 'claim-failed', error: reason };
    }
    if (saved?.updated) { remember(projectID, saved.task); return null; }
    const current = saved?.task;
    if (current) {
      if (!sameSchedule(current, task) || current.targetSessionId || !current.enabled) follow(projectID, current, due);
      else {
        remember(projectID, current);
        timers.rearmFromTaskOrCompute(projectID, taskID, current, Math.max(Date.now(), due + 1));
      }
    }
    return { ...skip(), reason: 'occurrence-claimed' };
  }
  async function complete(projectID: string, task: Task, startedAt: number, reason: Reason, due?: number, mayStart?: MayStart): Promise<Result> {
    const taskID = task.id;
    const info = { projectID, taskID };
    const check = createNewSessionCheck(runCheckCommand);
    let status: 'sent' | 'error' | 'skipped' = 'sent';
    let sessionID: string | undefined;
    let directory: string | undefined;
    let createdID: string | undefined;
    let isolation: ScheduledWorktree | null = null;
    let duration = 0;
    let error: string | undefined;
    let statusCode: unknown;
    const isolationFields = (tree: ScheduledWorktree | null) => ({ lastRunIsolated: tree ? true : undefined,
      lastRunBranch: tree && task.cleanupWorktree === false && tree.branch ? String(tree.branch) : undefined });
    const created = async (id: string, tree: ScheduledWorktree | null) => {
      createdID = id;
      isolation = tree;
      try { remember(projectID, (await store.updateScheduledTaskState(projectID, taskID, { lastSessionId: id, ...isolationFields(tree) })).task); }
      catch (cause) { logger.warn?.('[ScheduledTasks] failed to record the run session', { ...info, error: message(cause) }); }
    };
    const single = reason === 'scheduled' && task.schedule.kind === 'once';
    try {
      const sent = await bounded(execute(projectID, taskOf(projectID, taskID) ?? task, check, created, mayStart), maxRunDurationMs);
      sessionID = sent.sessionID;
      directory = sent.directory;
      duration = sent.durationMs;
      isolation = sent.tree;
      logger.info?.('[ScheduledTasks] run dispatched', { ...info, status, reason, sessionID, durationMs: duration });
    } catch (cause) {
      if (cause instanceof TaskCheckSkipped) { status = 'skipped'; error = cause.message; }
      else {
        if (single && finite(due) && !createdID && await folder.offlineFolder(projectID)) return defer(projectID, task, due, true);
        status = 'error';
        error = message(cause);
        statusCode = controlErrorFields(cause)?.statusCode;
        logger.warn?.('[ScheduledTasks] run failed', { ...info, reason, status, error });
      }
    }
    const finished = Date.now();
    const latest = single ? await once.consume(projectID, task) : taskOf(projectID, taskID) ?? task;
    const next = computeNextRunAt(latest, finished);
    const common = { lastDurationMs: duration || Math.max(0, finished - startedAt), lastSessionId: sessionID ?? createdID,
      runningOwner: undefined, nextRunAt: finite(next) ? next : undefined, updatedAt: finished };
    const patch: Patch = { ...check.statePatch(status, error), ...common, ...isolationFields(isolation) };
    const same = (row: Task, original: Task) => row.enabled === original.enabled && sameSchedule(row, original);
    async function write() {
      const saved = await store.updateScheduledTaskState(projectID, taskID, patch, row => {
        const retry = once.pendingFor(row);
        if (retry !== null) {
          const deadline = row.state.nextRunAt;
          return { ...patch, nextRunAt: row.state.lastScheduledFor === retry && finite(next) ? Math.max(deadline ?? 0, next) : deadline };
        }
        if (same(row, task) && same(row, latest)) return patch;
        return { ...patch, nextRunAt: schedule(timing, row, false, Date.now()).nextRunAt };
      });
      if (saved.task) armSaved(projectID, saved.task);
      else { timers.clearTimerForKey(key(projectID, taskID)); projects.get(projectID)?.delete(taskID); }
      return saved.task;
    }
    let saved;
    const result = { ok: status === 'sent', status, sessionID, directory, error, statusCode };
    try { saved = await write(); }
    catch (failure) {
      const persistError = message(failure);
      logger.warn?.('[ScheduledTasks] run completion state write failed', { ...info, reason, error: persistError });
      const recovered = { ...latest, state: { ...latest.state, lastStatus: status, lastError: status === 'sent' ? undefined : error, ...common } };
      try { saved = await write(); }
      catch (retry) {
        logger.warn?.('[ScheduledTasks] run completion state retry failed', { ...info, reason, error: message(retry) });
        const current = taskOf(projectID, taskID);
        if (current && same(current, latest) && pending(current) === null) {
          const fallback = { ...current, state: recovered.state };
          remember(projectID, fallback);
          timers.rearmFromTaskOrCompute(projectID, taskID, fallback, finished);
        }
        saved = taskOf(projectID, taskID);
      }
      return { ...result, task: saved ?? recovered, persistError, reason: 'completion-state-failed' };
    }
    try { emitTaskRunEvent?.({ ...info, ranAt: finished, status, ...sessionID && { sessionID } }); } catch { void 0; }
    return { ...result, task: saved ?? null, ...isolation && { isolation: { directory: isolation.directory, branch: isolation.branch ?? null } } };
  }
  function sessions(operation: string) {
    if (!existing) throw new TypeError(`Cannot read properties of null (reading '${operation}')`);
    return existing;
  }
  return {
    async start() {
      if (started) return;
      started = true;
      let records: Cleanup[] = [];
      try { records = await store.listScheduledWorktreeCleanups?.() ?? []; }
      catch (error) { logger.warn?.('[ScheduledTasks] failed to resume worktree cleanup', controlErrorFields(error)?.message ?? error); }
      await syncAllProjects();
      const owners: Owners = new Map();
      for (const record of records) {
        const { ownerPID, ownerInstance, sessionID } = record;
        if (ownerPID > 0 && ownerPID !== process.pid && ownerInstance) {
          try {
            if (!owners.has(ownerPID)) owners.set(ownerPID, readProcessInstance(ownerPID));
            if (await owners.get(ownerPID) === ownerInstance) {
              logger.info?.('[ScheduledTasks] cleanup owned by another server instance; skipping', { sessionID, ownerPID, worktree: record.worktreeDirectory });
              continue;
            }
          } catch (error) {
            logger.warn?.('[ScheduledTasks] cannot verify cleanup owner; skipping', { sessionID, ownerPID, error: controlErrorFields(error)?.message ?? error });
            continue;
          }
        }
        cleanup(record);
      }
    },
    stop() {
      if (!started) return;
      started = false;
      for (const controller of cleanups.values()) controller.abort();
      cleanups.clear();
      timers.clearAll();
      queued.clear();
      pool.queue.length = 0;
    },
    syncAllProjects, syncProject: id => syncProject(id), runNow: createRunNow({ runningTaskKeys: running, queuedTaskKeys: queued, runTask }),
    getStatus: () => statusOf(pool, existing?.pendingAdmissions() ?? 0),
    validateTarget: (...args) => sessions('validateTarget').validateTarget(...args),
    listEligibleTargets: (...args) => sessions('listEligibleTargets').listEligibleTargets(...args),
    beforeScheduledTaskSend: (...args) => sessions('beforeSend').beforeSend(...args),
    async onScheduledTaskResult(...args) { return once.settle(args[0].projectId, args[1], await sessions('result').result(...args)); },
    cancelWaitingPrompt: once.cancel,
  };
};
