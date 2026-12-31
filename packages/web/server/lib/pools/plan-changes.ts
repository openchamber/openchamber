import { isDeepStrictEqual } from 'node:util';
import { taskDefinition, type Item, type Pool, type Task } from './contracts.js';
import { coordinator, coordinatorTask, members, protectCoordinator, reservedForLead } from './coordinator.js';
import { taskTitle } from './titles.js';

const started = (task: Item) => task.attempts > 0 || task.attempt || task.startedAt !== undefined || task.state === 'done';

export function validateAssignments(pool: Pool, byKey: Map<string, Item>) {
  const count = members(pool).length;
  if (count > 200 || pool.roles.length > 32) throw new Error(`A squad holds 200 tasks in all, finished ones included, and 32 roles; this would make ${count} and ${pool.roles.length}. Put new work in a new squad with squad.create.`);
  for (const role of pool.roles) {
    if (!pool.approvedModels.includes(role.model)) throw new Error(`Model not approved: ${role.model}`);
  }
  for (const item of pool.tasks) {
    if (!pool.roles.some(r => r.name === item.role)) throw new Error(`Unknown role: ${item.role}. Roles here: ${pool.roles.map(r => r.name).join(', ')}. Add one with squad.configure roles:[{name,model}].`);
    if (item !== coordinatorTask(pool)) protectCoordinator(pool, item);
    if (item.verifies && item.state !== 'cancelled') {
      const other = pool.tasks.find(t => t !== item && t.state !== 'cancelled' && t.verifies === item.verifies);
      if (other) throw new Error(`"${byKey.get(item.verifies)?.title}" (${item.verifies}) has two checks: "${item.title}" (${item.key}) and "${other.title}" (${other.key}). Repeat ${pool.requests ? 'openchamber_report' : 'squad.enqueue'} with only one verifies entry for this task.`);
    }
    if (item.verifies && byKey.get(item.verifies)?.verifies) throw new Error('Verify the original work directly');
    if (item.phases && new Set(item.phases.map(p => p.name)).size !== item.phases.length) throw new Error('Phase names must be unique');
  }
}

function editableFields({ title, brief, role, dependsOn, dependencyConditions, verifies }: Task) {
  return { title, brief, role, dependsOn, dependencyConditions, verifies };
}

export function* planChanges(pool: Pool, tasks: Task[], source?: string) {
  const revising = pool.requests && source === coordinator;
  const seen = new Set<string>();
  for (const input of tasks) {
    if (revising && seen.has(input.key)) throw new Error(`Send only one task for ${input.key}.`);
    seen.add(input.key);
    input.title = taskTitle(input);
    input.dependsOn = [...new Set([...input.dependsOn, ...Object.keys(input.dependencyConditions ?? {})])];
    protectCoordinator(pool, input);
    const prior = pool.tasks.find(t => t.key === input.key);
    if (prior && !revising) {
      if (!isDeepStrictEqual(taskDefinition.parse(prior), input)) throw new Error(`Conflicting task key: ${input.key}`);
      continue;
    }
    if (prior && reservedForLead(pool, prior)) throw new Error(`The lead decides ${prior.key} and its checks. Ask the lead.`);
    if (prior && (started(prior) || prior.state === 'cancelled')) {
      throw new Error(`Cannot replace ${input.key}: tell its author with squad.message or use a decision.`);
    }
    if (prior?.verifies && prior.verifies !== input.verifies) {
      const author = pool.tasks.find(t => t.key === prior.verifies);
      if (author && started(author)) throw new Error(`${prior.key} must still verify ${author.key} because its author has started.`);
    }
    const fields = editableFields(input);
    if (prior && isDeepStrictEqual(editableFields(prior), fields)) continue;
    yield { prior, input, fields };
  }
}
