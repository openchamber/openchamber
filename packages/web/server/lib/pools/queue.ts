import { randomUUID } from 'node:crypto';
import { planChanges, validateAssignments } from './plan-changes.js';
import { parked } from './member-wait.js';
import { z } from 'zod';
import { providerFailure } from '../watch/provider.js';
import { parkCoordinator, resumeStopped, stopSquad } from './resume.js';
import { canAnalyze, dependenciesFor, dependencyMet, verifierOf } from './dependencies.js';
import { resumeStep } from '../watch/continuation.js';
import { coordinatorTitle, deriveTitle, squadTitle, taskTitle, titleInstruction } from './titles.js';
import type { JsonValue } from '../shared/json-values.js';
import { createMessageId } from '../dispatch-results/message.js';
import { lastReplyExcerpt } from '../dispatch-results/result-text.js';
import { answerInput, changes, createInput, decisionInput, enqueueInput, helpPrefix, readReport, resolutionInput, type Attempt, type Item, type Pool, type Profile, type Task, type Usage, type Report } from './contracts.js';
import type { latest } from './knowledge.js';
import { parseSquadInput } from './input.js';
import { shownId } from './names.js';
import { artifactPrompt } from './artifacts.js';
import { messagePrompt, readdressPending, sendMessage } from './messaging.js';
import { taskInputs, completionNote, resultLabel } from './results.js';
import { closeAttempt, workerFor, resumeWorker } from './workers.js';
import { rememberEnding } from './task-ending.js';
import { alertLead, beginPass, coordinator, coordinatorPrompt, coordinatorTask, currentRequest, memberInstructions, members, reservedForLead } from './coordinator.js';

export { projection, taskTotals } from './projection.js';

export { dependenciesFor, dependencyMet };

export function resourcesFor(item: Item) {
  return [...new Set([...item.resources, ...(item.phases?.[item.phaseIndex ?? 0]?.resources ?? [])])];
}

function validate(pool: Pool) {
  const byKey = new Map(pool.tasks.map(t => [t.key, t]));
  const complete = new Set<string>();
  const visiting = new Set<string>();
  function visit(id: string) {
    if (complete.has(id)) return;
    const task = byKey.get(id);
    if (!task) throw new Error(`Unknown dependency: ${id}`);
    if (visiting.has(id)) {
      const path = [...visiting];
      throw new Error(`Circular dependency: ${[...path.slice(path.indexOf(id)), id].join(' -> ')}. Remove the backward dependsOn edge. To insert a step before an unstarted check, send the step with dependsOn:["author"] and re-send the check under its original key with verifies:"author", dependsOn:["step"]. The step must not depend on the check.`);
    }
    visiting.add(id);
    for (const dep of dependenciesFor(pool, task)) visit(dep);
    visiting.delete(id);
    complete.add(id);
  }
  validateAssignments(pool, byKey);
  for (const item of pool.tasks) visit(item.key);
}

function recordProgress(pool: Pool) {
  const request = currentRequest(pool);
  if (!request) return;
  delete request.passPending;
  delete request.instruction;
  request.emptyPasses = 0;
}

export function enqueue(pool: Pool, tasks: Task[], source?: string) {
  let changed = false;
  for (const { prior, input, fields } of planChanges(pool, tasks, source)) {
    const target = input.verifies;
    if (pool.tasks.some(t => t.state === 'cancelled' && (target === t.key || input.dependsOn.includes(t.key)))) {
      throw new Error('A cancelled task cannot supply a dependency');
    }
    const started = target && pool.tasks.find(t => t.dependsOn.includes(target) && t.state !== 'queued' && t.state !== 'cancelled');
    if (started) {
      throw new Error(`"${started.title}" (${started.key}) already started after ${target}. Repeat ${pool.requests ? 'openchamber_report' : 'squad.enqueue'} with dependsOn:["${started.key}"] and no verifies on "${input.title}" (${input.key}).`);
    }
    if (prior) {
      Object.assign(prior, fields);
      if (prior.state === 'blocked') requeue(prior);
      pool.outbox = pool.outbox.filter(note => note.key !== prior.key);
    } else pool.tasks.push({ ...input, source, batch: currentRequest(pool)?.batch, state: 'queued', attempts: 0, queuedAt: Date.now() });
    changed = true;
  }
  validate(pool);
  if (!changed) return;
  recordProgress(pool);
  for (const queued of pool.tasks) {
    if (queued.state !== 'queued') continue;
    for (const key of dependenciesFor(pool, queued)) {
      const item = pool.tasks.find(t => t.key === key);
      if (!item || item.state !== 'done' || item.question || dependencyMet(pool, queued, key)) continue;
      if (item.outcome === 'fail' || item.outcome === 'partial') requestCorrection(pool, item);
      else if (item.requireAcceptance && !pool.tasks.some(t => t.verifies === key && t.state !== 'cancelled' && !t.accepted)) requestAcceptance(pool, item);
    }
  }
}

function requeue(task: Item) {
  rememberEnding(task);
  task.state = 'queued';
  task.queuedAt = Date.now();
  task.accepted = false;
  delete task.escalated;
  delete task.closed;
  delete task.outcome;
  delete task.question;
  delete task.finishedAt;
}

function setRoles(pool: Pool, profiles: Profile[]) {
  const roles = new Map(pool.roles.map(r => [r.name, r]));
  for (const profile of profiles) roles.set(profile.name, profile);
  pool.roles = [...roles.values()];
}

export function create(owner: string, directory: string, raw: z.input<typeof createInput>): Pool {
  const input = createInput.parse(raw);
  const pool: Pool = { ...input, version: 1, poolId: `pool_${randomUUID()}`, owner, directory, revision: 0, pid: process.pid,
    tasks: [], roles: [], state: 'running', explicitVerification: true, knowledge: [], outbox: [], messages: [] };
  const [model] = input.approvedModels;
  pool.title = squadTitle(pool);
  if (!model) throw new Error('Approve a model before starting a squad');
  const managed = input.authority && !input.tasks.length;
  const defaults = ['discover', 'execute', 'verify', 'integrate', ...managed ? [coordinator] : []];
  pool.inheritedRoles = defaults.filter(name => !input.roles.some(r => r.name === name));
  setRoles(pool, defaults.map(name => ({ name, model })));
  setRoles(pool, input.roles);
  if (managed && input.authority) {
    pool.requests = [{ batch: 1, outcome: input.goal, authority: input.authority }];
    pool.tasks.push({ key: coordinator, title: coordinatorTitle, role: coordinator, worker: coordinator, brief: input.goal,
      state: 'queued', queuedAt: Date.now(), attempts: 0, dependsOn: [], resources: [] });
    validate(pool);
    return pool;
  }
  enqueue(pool, input.tasks.length ? input.tasks : [{
    key: 'discovery', role: 'discover', brief: 'Plan only the tasks the goal needs. Return tasks for other workers. For synthesis use dependsOn and dependencyConditions:{audit:"result"} to read a completed audit even when its verdict is negative. Use verifies only for an independent check the goal requires.',
    dependsOn: [], resources: [],
  }]);
  return pool;
}

export function remember(pool: Pool, values: string[], task?: Item) {
  if (task?.attempt) task.attempt.progressAt = Date.now();
  for (const text of values) {
    pool.knowledge.push({ source: task?.key ?? 'owner', text, attempt: task?.attempts,
      sessionId: task ? task.attempt?.sessionId ?? task.sessionId : pool.owner });
  }
}

export function mutate(pool: Pool, action: string, raw: JsonValue | undefined, extraCorrection = false) {
  if (pool.closedAt !== undefined) throw new Error('This squad is permanently closed');
  if (action === 'squad.close') {
    if (pool.state !== 'done') throw new Error('Finish the squad before closing it, or use squad.stop to cancel running work');
    for (const task of pool.tasks) {
      delete task.question;
      delete task.escalated;
    }
    pool.closedAt = Date.now();
    pool.outbox = pool.outbox.filter(note => note.kind === 'question' && !note.key);
    delete pool.bindings;
    return;
  }
  if (action === 'squad.enqueue') {
    if (pool.state === 'stopping' || pool.state === 'stopped') throw new Error('This squad is stopping or stopped');
    const previous = pool.tasks.length;
    enqueue(pool, parseSquadInput(action, enqueueInput, raw).tasks);
    if (pool.state === 'done' && pool.tasks.length > previous) {
      pool.state = 'running';
      pool.outbox = pool.outbox.filter(n => n.kind !== 'result');
    }
    return;
  }
  if (action === 'squad.accept' || action === 'squad.rework' || action === 'squad.resolve') {
    const resolution = action === 'squad.resolve' ? parseSquadInput(action, resolutionInput, raw) : undefined;
    const { key, reason } = resolution ?? parseSquadInput(action, decisionInput, raw);
    const item = pool.tasks.find(t => t.key === key);
    if (!item) throw new Error(`No task ${key} in this squad`);
    if (item === coordinatorTask(pool) && (!item.attempt || !resolution || resolution.decision === 'cancel')) {
      throw new Error('Answer the coordinator, retry its active attempt or stop the squad.');
    }
    if (pool.state === 'stopping' || pool.state === 'stopped') throw new Error('This squad is stopping or stopped');
    if (resolution?.decision === 'close') {
      closeResult(pool, item, resolution);
      return;
    }
    if (resolution && item.attempt) {
      stopAttempt(pool, item, item.attempt, resolution);
      return;
    }
    if (resolution?.decision === 'cancel' && (item.state === 'queued' || item.state === 'blocked')) {
      dropWaiting(pool, item, reason);
      return;
    }
    if (item.state !== 'done') throw new Error(`Choose a completed task. ${wayOut(item)}`);
    if (resolution?.decision === 'finish') throw new Error('Only a running task whose worker already sent its final report can finish');
    if (resolution && (!item.escalated || resolution.attempt !== item.attempts)) throw new Error('No pending escalation for this attempt');
    if (resolution?.decision === 'cancel') {
      cancelBranch(pool, item, reason);
      return;
    }
    if (action === 'squad.accept') {
      if (item.outcome !== 'pass' || pool.tasks.some(t => t.verifies === key && t.state !== 'cancelled' && !t.accepted)) {
        const checks = pool.tasks.filter(t => t.verifies === key && t.state !== 'cancelled' && !t.accepted).map(t => `${t.key} (${t.state}${t.outcome ? `, ${t.outcome}` : ''})`);
        throw new Error(item.outcome === 'pass'
          ? `${key} still waits for its checks: ${checks.join(', ')}. Accept a check that passed, or cancel one you no longer need with squad.resolve.`
          : `${key} ended as ${item.outcome ?? 'no outcome'}, and only a pass can be accepted. Close it as it is with squad.resolve squad:{key:"${key}",decision:"close",reason}, return it with squad.rework, or let dependents take it as it is with squad.configure tasks:[{key:"<dependent>",dependencyConditions:{"${key}":"result"}}].`);
      }
      if (!item.accepted) recordProgress(pool);
      item.accepted = true;
      delete item.escalated;
      const author = item.verifies && pool.tasks.find(t => t.key === item.verifies);
      if (author) {
        if (author.requireAcceptance) requestAcceptance(pool, author);
        else author.accepted = true;
      }
      delete item.question;
    } else {
      const author = item.verifies ? pool.tasks.find(t => t.key === item.verifies) : item;
      if (!author) throw new Error('Missing author task');
      const verifier = verifierOf(pool, author.key);
      if (author.state !== 'done' || (verifier && verifier.state !== 'done' && verifier.state !== 'queued') ||
        pool.tasks.some(t => t !== verifier && t.state !== 'queued' && t.state !== 'cancelled' &&
          ((t.dependsOn.includes(author.key) && t.dependencyConditions?.[author.key] !== 'result') || (verifier && t.dependsOn.includes(verifier.key))))) {
        throw new Error('Create a follow-up when downstream work has started');
      }
      if (!rework(author, verifier, reason, Boolean(resolution) || extraCorrection)) throw new Error('Rework limit reached. Resolve the escalation or plan a separate follow-up');
      recordProgress(pool);
      if (pool.state === 'done') pool.state = 'running';
      pool.outbox = pool.outbox.filter(n => n.kind !== 'result' && n.key !== author.key && n.key !== verifier?.key);
    }
    (item.decisions ??= []).push({ action: resolution ? 'retry' : action, by: pool.owner, at: Date.now(), attempt: item.attempts, reason });
    pool.outbox = pool.outbox.filter(n => n.key !== key);
    return;
  }
  if (action === 'squad.resume' && pool.state === 'stopped') {
    const manager = coordinatorTask(pool);
    const plan = manager?.state === 'cancelled' && manager.history?.at(-1)?.report;
    resumeStopped(pool);
    for (const task of members(pool)) {
      if (!task.question || !reservedForLead(pool, task)) continue;
      if (task.state === 'done') requestCorrection(pool, task, task.outcome === 'pass');
      else askBlocked(pool, task, task.question);
    }
    if (plan && plan.state === 'done') enqueue(pool, plan.tasks.filter(t => !pool.tasks.some(old => old.key === t.key)), coordinator);
    return;
  }
  if (pool.state !== 'running' && pool.state !== 'paused') throw new Error('This squad is closing or finished');
  switch (action) {
    case 'squad.configure': {
      const input = parseSquadInput(action, changes, raw);
      if (input.expectedRevision !== undefined && pool.revision !== input.expectedRevision) throw new Error('Squad changed. Read squad.status again');
      const request = currentRequest(pool);
      if (input.outcome) {
        pool.goal = input.outcome;
        if (request) request.outcome = input.outcome;
      }
      if (input.authority) {
        pool.authority = input.authority;
        if (request) request.authority = input.authority;
      }
      if (request && (input.outcome || input.authority)) {
        request.instruction = input.outcome ?? input.authority;
        if (!coordinatorTask(pool)?.attempt || coordinatorTask(pool)?.attempt?.report) pool.changedInstructions = true;
      }
      if (input.outcome || input.authority) {
        const active = pool.tasks.filter(t => t.attempt && !t.attempt.report && !t.attempt.delivered).map(t => t.key);
        if (active.length) {
          const instruction = [`Updated squad assignment (revision ${pool.revision + 1})`, `Outcome: ${pool.goal}`, pool.authority && `Authority: ${pool.authority}`].filter(Boolean).join('\n');
          for (let offset = 0; offset < instruction.length; offset += 4000) {
            sendMessage(pool, { to: { tasks: active }, text: instruction.slice(offset, offset + 4000) });
          }
        }
      }
      if (input.approvedModels) {
        const inherited = pool.inheritedRoles ?? pool.roles.filter(r => ['discover', 'execute', 'verify', 'integrate'].includes(r.name)
          && r.model === pool.approvedModels[0] && Object.keys(r).length === 2).map(r => r.name);
        for (const role of pool.roles) if (inherited.includes(role.name)) role.model = input.approvedModels[0] ?? role.model;
        pool.approvedModels = input.approvedModels;
        pool.inheritedRoles = inherited;
      }
      if (input.title !== undefined) pool.title = squadTitle({ ...pool, title: input.title });
      if (input.roles) {
        pool.inheritedRoles = pool.inheritedRoles?.filter(name => !input.roles?.some(r => r.name === name));
        setRoles(pool, input.roles);
      }
      if (input.removeRoles) pool.roles = pool.roles.filter(role => !input.removeRoles?.includes(role.name));
      for (const replacement of input.tasks ?? []) {
        const task = pool.tasks.find(t => t.key === replacement.key);
        if (!task || (task.state !== 'queued' && task.state !== 'blocked')) throw new Error(`Only queued or blocked tasks can change: ${replacement.key}`);
        if (task === coordinatorTask(pool)) throw new Error('Set outcome and authority on the squad.');
        if (task.attempts && replacement.verifies !== undefined && task.verifies !== replacement.verifies) throw new Error('Keep the original verification target');
        const derived = task.title === deriveTitle(task.brief, task.key);
        Object.assign(task, givenFields(replacement, raw));
        if (derived && replacement.brief && replacement.title === undefined) delete task.title;
        task.title = taskTitle(task);
        task.dependsOn = [...new Set([...task.dependsOn, ...Object.keys(task.dependencyConditions ?? {})])];
      }
      if (input.limit) pool.limit = input.limit;
      validate(pool);
      if (input.tasks) {
        for (const item of pool.tasks) {
          if (item.state !== 'done' || !item.question || (item.outcome !== 'fail' && item.outcome !== 'partial') || !canAnalyze(pool, item)) continue;
          if (pool.tasks.some(t => t.state === 'queued' && t.dependsOn.includes(item.key) && !dependencyMet(pool, t, item.key))) continue;
          delete item.question;
          delete item.escalated;
          pool.outbox = pool.outbox.filter(note => note.key !== item.key);
        }
      }
      break;
    }
    case 'squad.answer': {
      const input = parseSquadInput(action, answerInput, raw);
      const task = pool.tasks.find(t => t.key === input.key && (t.state === 'blocked' || (t.question && (t === coordinatorTask(pool) || t.attempt?.report?.state === 'needs-decision'))));
      if (!task) {
        const named = pool.tasks.find(t => t.key === input.key);
        throw new Error(named ? `${named.key} has no pending question: it is ${named.state}. To tell its worker something use squad.message with squad:{to:{task:"${named.key}"},text:"..."}.` : `Unknown task: ${input.key}`);
      }
      const help = task.continueAfterQuestion && (task.attempt ? task.attempt.requestedHelp : task.history?.at(-1)?.requestedHelp);
      const request = currentRequest(pool);
      if (request && task === coordinatorTask(pool) && pool.result?.source === 'records') {
        request.rejected = 0;
        delete pool.result;
      }
      if ('answer' in input) {
        if (help) throw new Error('Answer a help request with attempt, decision and reason');
        task.answer = input.answer;
      } else {
        if (!help || (input.attempt !== undefined && task.attempts !== input.attempt)) throw new Error('No pending help request for this attempt');
        const request = task.attempt?.report ?? task.history?.at(-1)?.report;
        const helper = input.decision === 'approve' && (input.helper ?? {
          key: `help-${randomUUID()}`, title: input.title ?? request?.requestedTitle, brief: request?.requestedTask ?? request?.question ?? task.brief,
          role: 'execute', resources: task.resources, authority: task.authority,
        });
        if (helper) {
          if (pool.tasks.some(t => t.key === helper.key)) throw new Error('Choose a new helper key');
          task.dependsOn.push(helper.key);
          task.dependencyConditions = { ...task.dependencyConditions, [helper.key]: 'result' };
          enqueue(pool, [{ ...helper, worker: 'fresh', dependsOn: [] }], task.key);
        }
        const verdict = input.decision === 'approve' ? 'approved' : 'declined';
        task.answer = `Help ${verdict}${helper ? ` (see ${helper.key} in Inputs)` : ''}: ${input.reason}`;
        (task.decisions ??= []).push({ action: input.decision, by: pool.owner, at: Date.now(), attempt: task.attempts, reason: input.reason });
      }
      if (!task.replyTo) recordProgress(pool);
      if (task === coordinatorTask(pool)) delete pool.peerQuestion;
      if (task === coordinatorTask(pool) && task.attempt && 'answer' in input) {
        delete task.question;
        if (task.attempt.report?.state === 'needs-decision') task.attempt.questionAnswered = true;
        else if (task.attempt.report || task.attempt.delivered) pool.changedInstructions = true;
        else {
          for (let offset = 0; offset < input.answer.length; offset += 4000) {
            sendMessage(pool, { to: { task: task.key }, text: input.answer.slice(offset, offset + 4000) });
          }
          delete task.answer;
        }
      } else if (task.attempt) {
        task.attempt.questionAnswered = true;
        delete task.question;
      } else requeue(task);
      pool.outbox = pool.outbox.filter(n => n.key !== task.key);
      break;
    }
    case 'squad.pause': pool.state = 'paused'; break;
    case 'squad.resume': pool.state = 'running'; break;
    case 'squad.stop':
      for (const item of pool.tasks) {
        const resolution = item.attempt?.resolution;
        if (resolution?.decision === 'cancel') cancelAfter(pool, item, resolution.reason);
      }
      stopSquad(pool);
      finish(pool);
      break;
    default: throw new Error('Unknown squad action');
  }
}

function wayOut(item: Item) {
  const { key, state, attempts } = item;
  if (state === 'running') return `${key} is running attempt ${attempts}. To stop its worker use squad.resolve with squad:{key:"${key}",attempt:${attempts},decision:"retry" or "cancel",reason}.`;
  if (state === 'blocked') return `${key} waits for squad.answer. To close it as it is use squad.resolve with decision "close".`;
  return `${key} is ${state}.`;
}

function stopAttempt(pool: Pool, item: Item, current: Attempt, { attempt, decision, reason }: z.infer<typeof resolutionInput>) {
  if (attempt !== item.attempts) throw new Error(`${item.key} is running attempt ${item.attempts}, not ${attempt}`);
  if (decision === 'finish' && !current.report) throw new Error(`The worker of ${item.key} has not sent a final report. Use decision "retry" or "cancel".`);
  current.resolution = { decision, reason };
  pool.outbox = pool.outbox.filter(note => note.key !== item.key);
}

function givenFields(patch: { key: string }, raw: JsonValue | undefined) {
  const sent = z.object({ tasks: z.array(z.looseObject({ key: z.string() })) }).parse(raw).tasks.find(({ key }) => key === patch.key);
  return Object.fromEntries(Object.entries(patch).filter(([name]) => sent && name in sent));
}

function dropWaiting(pool: Pool, item: Item, reason: string) {
  item.state = 'cancelled';
  item.reason = reason;
  item.finishedAt = Date.now();
  readdressPending(pool, item);
  const author = item.verifies && pool.tasks.find(t => t.key === item.verifies);
  if (author && author.state === 'done' && author.outcome === 'pass') requestAcceptance(pool, author);
  cancelBranch(pool, item, reason);
}

function closeResult(pool: Pool, item: Item, { attempt, reason, dependents }: z.infer<typeof resolutionInput>) {
  const { key, state, outcome } = item;
  if (item.attempt) throw new Error(wayOut(item));
  if (state !== 'done' && state !== 'blocked') throw new Error(`${key} is ${state}. Only a result can be closed. Drop a queued task with decision "cancel".`);
  if (item.accepted) throw new Error(`${key} is already ${item.closed ? 'closed' : 'accepted'}`);
  if (state === 'done' && outcome === 'pass') throw new Error(`${key} passed. Take it with squad.accept.`);
  if (attempt && attempt !== item.attempts) throw new Error(`The latest attempt of ${key} is ${item.attempts}, not ${attempt}`);
  const held = pool.tasks.filter(t => (t.state === 'queued' || t.state === 'blocked') && t !== item
    && dependenciesFor(pool, t).includes(key) && !dependencyMet(pool, t, key));
  if (held.length && !dependents) {
    throw new Error(`Work waits for ${key}: ${held.map(t => t.key).join(', ')}. Add dependents:"start" to let it start with this result, or dependents:"cancel" to cancel it with everything after it.`);
  }
  if (dependents === 'cancel') cancelAfter(pool, item, reason);
  if (dependents === 'start') {
    for (const { dependencyConditions } of held) if (dependencyConditions?.[key]) dependencyConditions[key] = 'accepted';
  }
  if (state === 'blocked') {
    const report = item.history?.at(-1)?.report;
    item.state = 'done';
    item.outcome = outcome ?? (report?.outcome === 'partial' ? 'partial' : report?.state === 'failed' || report?.outcome === 'fail' ? 'fail' : 'blocked');
    item.finishedAt ??= Date.now();
    delete item.continueAfterQuestion;
    readdressPending(pool, item);
  }
  item.closed = reason;
  recordProgress(pool);
  item.accepted = true;
  delete item.question;
  delete item.escalated;
  pool.outbox = pool.outbox.filter(note => note.key !== key);
  (item.decisions ??= []).push({ action: 'close', by: pool.owner, at: Date.now(), attempt: item.attempts, reason });
  const author = item.verifies && pool.tasks.find(t => t.key === item.verifies);
  if (author && author.state === 'done') {
    if (author.requireAcceptance) requestAcceptance(pool, author);
    else author.accepted = true;
  }
  if (pool.state !== 'done') finish(pool);
}

function cancelAfter(pool: Pool, item: Item, reason: string) {
  const cancelled = new Set<string>();
  let changed;
  do {
    changed = false;
    for (const task of pool.tasks) {
      if (task.state !== 'queued' && task.state !== 'blocked') continue;
      if (!dependenciesFor(pool, task).some(key => cancelled.has(key) || (key === item.key && !dependencyMet(pool, task, key)))) continue;
      task.state = 'cancelled';
      task.reason = reason;
      task.finishedAt = Date.now();
      delete task.question;
      cancelled.add(task.key);
      changed = true;
    }
  } while (changed);
  pool.outbox = pool.outbox.filter(({ key }) => !key || !cancelled.has(key));
  for (const { key, verifies } of pool.tasks) {
    const author = verifies && cancelled.has(key) && pool.tasks.find(t => t.key === verifies);
    if (author && author.state === 'done' && author.outcome === 'pass') requestAcceptance(pool, author);
  }
}

function cancelBranch(pool: Pool, item: Item, reason: string) {
  if (!item.replyTo) recordProgress(pool);
  cancelAfter(pool, item, reason);
  delete item.escalated;
  delete item.question;
  (item.decisions ??= []).push({ action: 'cancel', by: pool.owner, at: Date.now(), attempt: item.attempts, reason });
  pool.outbox = pool.outbox.filter(({ key }) => key !== item.key);
  if (pool.state !== 'done') finish(pool);
}

function rework(author: Item, verifier: Item | undefined, reason: string, authorized = false) {
  const count = author.reworks ?? 0;
  if (!authorized && count >= (verifier?.maxRework ?? author.maxRework ?? 2)) return false;
  author.reworks = count + 1;
  author.reason = reason;
  requeue(author);
  if (verifier) {
    verifier.phaseIndex = 0;
    verifier.reason = `Recheck ${author.key} after correction ${author.reworks}.`;
    requeue(verifier);
  }
  return true;
}

function finish(pool: Pool) {
  if (currentRequest(pool) && pool.state !== 'stopping') return;
  if (pool.state === 'stopping' && !pool.tasks.some(t => t.attempt)) pool.state = 'stopped';
  else if (pool.tasks.every(t => t.state === 'done' || t.state === 'cancelled')) pool.state = 'done';
  else return;
  pool.outbox.push({ id: createMessageId(Date.now()), kind: 'result',
    text: completionNote(pool) });
}

function reviewLine(pool: Pool, item: Item) {
  if (item.verifies || item.replyTo) return '';
  const check = pool.tasks.find((task) => task.verifies === item.key && task.state !== 'cancelled');
  if (check) return `Your result is checked by task ${check.key}, which starts only after you report done. That check is the review of your work: do not ask for another.`;
  if (item.requireAcceptance) return 'The owner judges your result before it counts. Report done with your verdict and wait for nothing.';
  return 'If finished changes count only after the owner acts, such as arranging a review, ask for it with state needs-decision and question. Do not report them as partial.';
}

function prompt(pool: Pool, item: Item, profile: Profile, recent: ReturnType<typeof latest>, fence: string, resumed: boolean) {
  if (item.providerRetry === 'resume' && resumed) return [resumeStep, messagePrompt(pool, item), artifactPrompt(fence)].filter(Boolean).join('\n');
  if (item === coordinatorTask(pool)) {
    delete pool.changedInstructions;
    return [coordinatorPrompt(pool, item, resumed), profile.instructions, messagePrompt(pool, item), item.continuation].filter(Boolean).join('\n');
  }
  const phase = item.phases?.[item.phaseIndex ?? 0];
  const more = (item.phaseIndex ?? 0) + 1 < (item.phases?.length ?? 0);
  return [
    pool.requests ? memberInstructions : 'You are a squad worker, and this assignment is yours to finish. Decide what it leaves open the way its outcome points, and name each choice that matters in your report. Keep a question for a real fork: a choice the owner would judge differently from you, or one the assignment says is not yours; it goes to the owner, never the user. Do not launch subagents, sessions, leads, squads or workflows. Tell the owner in your report when repository rules require a review. The owner arranges that review once.',
    pool.authority && `Squad authority: ${pool.authority}`, ...(pool.requests ? [] : pool.instructions ?? []),
    `Call openchamber_report directly with summary. When the work is finished: done with evidence and outcome pass, fail (negative finding) or partial. A command you leave running on purpose (a server or an emulator others will use) is named in the summary. Technical failure: failed without outcome. For decisions use needs-decision and question or help:{task,title,reason}. ${titleInstruction} On older machines use question:"${helpPrefix} task" and summary for the reason.`,
    'If you cannot go on until someone gives you something (a build from a teammate, a path, a decision that is not yours), report state:"waiting" with a summary of exactly what you need and from whom, and end your turn. You are resumed when a message for you arrives or the task you named in waitingOn finishes. Do not start watchers or poll files to wait.',
    pool.requests ? '' : item.replyTo ? 'This is a read-only reply. Answer from the prior result. Ask only the owner for any additional work. Do not assign tasks or target another role.'
      : `In the final report add knowledge as facts and put what landed, status, unchecked work and commit messages in summary or evidence. Add planned tasks as [{key,title,brief,role,dependsOn,acceptance}]. ${titleInstruction} Use unique keys. For synthesis set dependsOn:["audit"] and dependencyConditions:{audit:"result"} to include negative conclusions. Missing conditions require acceptance. Use target only for a planned role question. Neither tasks nor target belongs in a help request.`,
    reviewLine(pool, item),
    item.verifies ? `Independently verify ${item.verifies}. Require direct evidence for pass. Give reproducible findings for fail.` : '',
    phase ? `Only perform phase ${phase.name}: ${phase.brief}. ${more ? 'Report outcome ready with evidence when this phase ends. The scheduler starts the next phase.' : 'This is the final phase.'}` : '',
    item.reason ? `Reason for this attempt: ${item.reason}` : '',
    item.followUp ? `Finding to address: ${JSON.stringify({ ...item.followUp, finding: item.linkedFinding })}` : '',
    messagePrompt(pool, item), artifactPrompt(fence),
    `Goal: ${pool.goal}`, `Role: ${profile.name}. ${profile.instructions ?? ''}`,
    !pool.requests && `Available roles: ${pool.roles.map(r => r.name).join(', ')}. Existing keys: ${pool.tasks.map(t => t.key).join(', ')}`,
    `Task ${item.key}: ${item.brief}`, item.authority ? `You decide: ${item.authority}` : '',
    item.acceptance && `Acceptance: ${item.acceptance}`,
    item.answer && `Owner answer: ${item.answer}`, (item.dependsOn.length || item.verifies || item.replyTo) && taskInputs(pool, item),
    recent.facts.length && `Shared facts: ${JSON.stringify(recent)}`,
    item.continuation,
  ].filter(Boolean).join('\n');
}

export interface Holder { poolId: string; key?: string | undefined }
export type Held = ReadonlyMap<string, Holder>;

export function heldResources(plans: { id: string; workers: { key?: string | undefined; resources: string[] }[] }[]) {
  return new Map(plans.flatMap(({ id, workers }) => workers.flatMap(({ key, resources }) =>
    resources.map((name): [string, Holder] => [name, { poolId: id, key }]))));
}

export type Blocker =
  | { reason: 'paused' }
  | { reason: 'squad-limit'; running: number; limit: number }
  | { reason: 'role-limit'; role: string; running: number; limit: number }
  | { reason: 'worker'; worker: string; key: string }
  | { reason: 'dependency'; key: string; state: Item['state'] | 'missing' }
  | { reason: 'resource'; name: string; squadId: string; key?: string | undefined };

export function blockers(pool: Pool, item: Item, held: Held): Blocker[] {
  const found: Blocker[] = [];
  const running = pool.tasks.filter(t => t.attempt);
  if (pool.state !== 'running') found.push({ reason: 'paused' });
  const profile = pool.roles.find(r => r.name === item.role);
  const manager = coordinatorTask(pool);
  if (!item.replyTo && item !== manager) {
    const active = running.filter(t => !t.replyTo && t !== manager && !parked(t.attempt));
    if (active.length >= pool.limit) found.push({ reason: 'squad-limit', running: active.length, limit: pool.limit });
    const limit = profile ? profile.limit ?? pool.limit : 0;
    const inRole = active.filter(t => t.role === item.role).length;
    if (inRole >= limit) found.push({ reason: 'role-limit', role: item.role, running: inRole, limit });
  }
  const worker = profile && workerFor(item, profile);
  const source = item.replyTo ?? item.key;
  const occupied = running.find(t => (worker && t.attempt?.worker === worker) || (t.replyTo ?? t.key) === source);
  if (occupied) found.push({ reason: 'worker', worker: worker ?? source, key: occupied.key });
  for (const key of dependenciesFor(pool, item)) {
    const state = pool.tasks.find(t => t.key === key)?.state ?? 'missing';
    if (!dependencyMet(pool, item, key)) found.push({ reason: 'dependency', key, state });
  }
  for (const name of resourcesFor(item)) {
    const holder = held.get(name);
    if (holder) found.push({ reason: 'resource', name, squadId: shownId(holder.poolId), key: holder.key });
  }
  return found;
}

export function* eligibleTasks(pool: Pool, held: Held, candidate?: Item) {
  for (const item of candidate ? [candidate] : pool.tasks) {
    if (item.state !== 'queued' || blockers(pool, item, held).length) continue;
    const profile = pool.roles.find(r => r.name === item.role);
    if (profile) yield { item, profile };
  }
}

export function claim(pool: Pool, held: Held, recent: () => ReturnType<typeof latest> = () => ({ facts: [], newest: 0, omitted: 0 }), candidate?: Item) {
  for (const { item, profile } of eligibleTasks(pool, held, candidate)) {
    const facts = recent();
    const fence = randomUUID();
    const binding = resumeWorker(pool, item, profile);
    const request = currentRequest(pool);
    if (request && item === coordinatorTask(pool)) beginPass(pool, item);
    else if (!item.replyTo) recordProgress(pool);
    item.attempt = { fence, profile, ...binding, knowledgeAfter: facts.newest,
      prompt: prompt(pool, item, profile, facts, fence, Boolean(binding.sessionId)), admitted: false, claimedAt: Date.now() };
    if (item.history?.at(-1)?.requestedHelp) delete item.answer;
    delete item.continueAfterQuestion;
    item.state = 'running';
    item.startedAt ??= item.attempt.claimedAt;
    item.attempts++;
    return item;
  }
  return;
}

function ask(pool: Pool, item: Item, question: string, instruction: string) {
  item.question = question.slice(0, 8000);
  if (item === coordinatorTask(pool)) return alertLead(pool, item.question);
  const context = item.history?.at(-1)?.context;
  pool.outbox.push({ id: createMessageId(Date.now()), kind: 'question', key: item.key,
    text: `Squad ${shownId(pool.poolId)}, task ${item.key}: ${item.question}\n${context ? `${context}\n` : ''}${instruction}` });
}

function askBlocked(pool: Pool, item: Item, question: string) {
  const help = item.continueAfterQuestion && item.history?.at(-1)?.requestedHelp;
  ask(pool, item, question, help
    ? `Use squad.answer with squadId and squad:{key:"${item.key}",attempt:${item.attempts},decision:"approve" or "decline",reason}. Approval starts the requested helper. The worker resumes with its result.`
    : 'Use squad.answer with squadId and squad:{key,answer}.');
}

function requestAcceptance(pool: Pool, item: Item) {
  if (item.question || item.accepted) return;
  requestCorrection(pool, item, true);
}

function requestCorrection(pool: Pool, item: Item, acceptance = false) {
  const author = item.verifies ? pool.tasks.find(t => t.key === item.verifies) : item;
  if (!author) throw new Error('Missing task for verification');
  const verifier = verifierOf(pool, author.key);
  const exhausted = (author.reworks ?? 0) >= (verifier?.maxRework ?? author.maxRework ?? 2);
  item.escalated = exhausted;
  const instruction = exhausted
    ? `Correction limit reached. Use squad.resolve with squad:{key:"${item.key}",attempt:${item.attempts},decision:"retry" or "cancel",reason}. Retry allows one more correction and check. Cancel skips only the work waiting on this result.`
    : 'Review squad.result. Use squad.rework with squad:{key,reason} to return the work to its author.';
  const closing = ' If nothing more is owed, close the result as it is with squad.resolve and squad:{key,decision:"close",reason}.';
  if (acceptance) {
    ask(pool, item, 'Review the evidence before accepting this work.',
      `Use squad.accept with squad:{key,reason} if satisfactory. Otherwise: ${instruction}`);
    return;
  }
  const dependent = canAnalyze(pool, item) && !item.legacyVerify && pool.tasks.find(t =>
    t.state === 'queued' && !t.verifies && t.dependsOn.includes(item.key) && (t.dependencyConditions?.[item.key] ?? 'accepted') === 'accepted');
  const advice = dependent
    ? `If ${dependent.key} only analyzes this verdict, use squad.configure with squad:{tasks:[{key:"${dependent.key}",dependencyConditions:{"${item.key}":"result"}}]}, adding any conditions it already has. Keep required checks in place.\n`
    : '';
  ask(pool, item, `${resultLabel(item)}: ${item.summary ?? 'Work requires review.'}`, advice + instruction + closing);
}

export function validateReport(item: Item, result: Report) {
  if (item.replyTo && (result.tasks.length || (result.question && result.target && result.target !== 'owner'))) {
    throw new Error('A read-only reply cannot assign tasks or request another role. Ask the owner instead.');
  }
  if (result.state === 'progress' || result.state === 'waiting') return;
  if (result.state === 'needs-decision' && !result.question) throw new Error('Include the question for the owner');
  if (result.decisions?.length) return;
  if (result.question || result.state === 'failed' || result.outcome === 'blocked') return;
  const more = (item.phaseIndex ?? 0) + 1 < (item.phases?.length ?? 0);
  if (result.outcome === 'ready' && !more) throw new Error('This is the final phase. Report pass, fail or partial');
  if (more && (!result.outcome || result.outcome === 'pass')) throw new Error('Report ready when this phase is complete');
  if ((item.verifies || (item.legacyVerify && item.attempt?.reportRequired)) && !result.outcome) throw new Error('Verification needs an explicit outcome');
  if ((item.verifies || item.legacyVerify) && result.outcome === 'pass' && result.findings?.length) throw new Error('Report open verification findings as fail or partial');
  if (item.attempt?.reportRequired && !result.tasks.length && !result.evidence.length && !result.artifacts?.length &&
    !result.findings?.length && result.outcome !== 'fail' && result.outcome !== 'partial') {
    throw new Error('Provide evidence for completed work');
  }
  if ((item.verifies || item.requireAcceptance || item.legacyVerify) && result.outcome === 'pass' && !result.evidence.length && !result.artifacts?.length) throw new Error('Verification needs evidence');
}

export function settle(pool: Pool, item: Item, text: string, failure?: string, usage?: Usage | null, idleId?: string, context?: string) {
  const resolution = pool.state === 'stopping' ? undefined : item.attempt?.resolution;
  if (resolution && resolution.decision !== 'finish') {
    const { decision, reason } = resolution;
    delete item.outcome;
    item.accepted = false;
    closeAttempt(pool, item, item.attempt?.report, `Stopped by the owner: ${reason}`, usage, idleId, context);
    item.reason = reason;
    if (decision === 'cancel') {
      item.state = 'cancelled';
      readdressPending(pool, item);
      const author = item.verifies && pool.tasks.find(t => t.key === item.verifies);
      if (author && author.outcome === 'pass') requestAcceptance(pool, author);
      cancelBranch(pool, item, reason);
      return;
    }
    requeue(item);
    (item.decisions ??= []).push({ action: decision, by: pool.owner, at: Date.now(), attempt: item.attempts, reason });
    return;
  }
  let result = item.attempt?.report;
  if (parkCoordinator(pool, item, result, failure, usage, idleId, context)) {
    const last = item.history?.at(-1);
    if (last && text) last.lastReply = lastReplyExcerpt(text);
    return;
  }
  const stall = item.attempt?.providerStall;
  if (stall && !result && pool.state !== 'stopping') {
    failure = providerFailure(stall);
    const resume = !item.providerRetry && idleId;
    const fresh = item.providerRetry !== 'fresh' && (item.reworks ?? 0) < (item.maxRework ?? 2);
    if (resume || fresh) {
      item.continuation = stall.continuation;
      closeAttempt(pool, item, undefined, failure, usage, resume ? idleId : undefined, context);
      item.providerRetry = resume ? 'resume' : 'fresh';
      if (!resume) item.reworks = (item.reworks ?? 0) + 1;
      requeue(item);
      return;
    }
  }
  delete item.providerRetry;
  delete item.continuation;
  if (!result && item.attempt?.reportRequired) failure ??= 'The worker ended without submitting a final report. What should it retry?';
  if (!failure && pool.state !== 'stopping') {
    if (!result) {
      const parsed = readReport(text);
      if (!parsed.success) throw parsed.error;
      result = parsed.data;
    }
    validateReport(item, result);
    failure = result.state === 'failed' ? result.summary : result.question;
    if (result.state === 'waiting' || result.state === 'progress') failure = 'The worker stopped before its final report.';
    if (result.outcome === 'blocked' || result.state === 'needs-decision') failure ??= result.summary;
    if (!failure && item.key === 'discovery' && item.role === 'discover' && pool.tasks.length === 1 && !result.tasks.length) {
      failure = 'Discovery returned no work. What should the squad investigate?';
    }
    if (!failure && !result.evidence.length && !result.tasks.length && !result.decisions?.length && !result.artifacts?.length && !result.findings?.length
      && result.state !== 'failed' && result.outcome !== 'fail' && result.outcome !== 'partial') {
      failure = 'The worker returned no evidence. What proof should it provide?';
    }
  }
  item.outcome = failure ? undefined : result?.outcome ?? 'pass';
  item.accepted = false;
  if (pool.state === 'stopping') delete item.outcome;
  const answered = item.attempt?.questionAnswered;
  if (result?.knowledge.length) remember(pool, result.knowledge, item);
  closeAttempt(pool, item, result, failure, usage, idleId, context);
  const closed = item.history?.at(-1);
  if (closed && !result && text) closed.lastReply = lastReplyExcerpt(text);
  if (pool.state === 'stopping') {
    item.state = 'cancelled';
    finish(pool);
    return;
  }
  if (result) {
    item.summary = result.summary;
    item.evidence = result.evidence;
    item.findings = result.findings;
    item.artifacts = result.artifacts;
    if (!failure || result.question === failure) {
      if (!pool.requests) enqueue(pool, result.tasks, item.key);
      else if (item === coordinatorTask(pool) && result.tasks.length) enqueue(pool, result.tasks.filter(t => !pool.tasks.some(old => old.key === t.key)), item.key);
    }
    if (result.question && failure === result.question) item.continueAfterQuestion = true;
    if (result.question && result.target && result.target !== 'owner' && failure === result.question) {
      const key = `help-${randomUUID()}`;
      item.dependsOn.push(key);
      enqueue(pool, [{ key, brief: result.question, role: result.target, dependsOn: [], resources: [] }], item.key);
      requeue(item);
      return;
    }
  }
  if (failure) {
    if (answered) return requeue(item);
    item.state = 'blocked';
    if (item.question && item.question === result?.question) return;
    askBlocked(pool, item, failure);
    return;
  }
  if (item.outcome === 'ready') {
    item.phaseIndex = (item.phaseIndex ?? 0) + 1;
    requeue(item);
    return;
  }
  item.state = 'done';
  item.accepted = item.outcome === 'pass' && !item.requireAcceptance && !verifierOf(pool, item.key);
  const author = item.verifies && pool.tasks.find(t => t.key === item.verifies && !t.closed);
  if (author) {
    author.accepted = item.accepted && !author.requireAcceptance;
    if (item.outcome === 'fail') {
      const reason = [item.summary, ...item.findings?.map(f => `${f.id}: ${f.title}. ${f.detail}`) ?? []].join('\n').slice(0, 8000);
      if (rework(author, item, reason)) return;
    }
  }
  const member = pool.requests && !item.replyTo && item !== coordinatorTask(pool);
  const request = member && currentRequest(pool);
  if (request) request.memberEvent = true;
  const review = member && (item.outcome !== 'pass' || item.findings?.length || result?.tasks.length);
  if (review && !reservedForLead(pool, item)) pool.changedInstructions = true;
  else if (member) recordProgress(pool);
  if (item.outcome !== 'pass' && (author || (member && reservedForLead(pool, item)) || pool.tasks.some(t => dependenciesFor(pool, t).includes(item.key) && !dependencyMet(pool, t, item.key)))) {
    requestCorrection(pool, item);
  } else if (item.requireAcceptance && item.outcome === 'pass' && !verifierOf(pool, item.key)) {
    requestAcceptance(pool, item);
  }
  if (author && author.requireAcceptance && item.accepted) {
    requestAcceptance(pool, author);
  }
  readdressPending(pool, item);
  finish(pool);
}
