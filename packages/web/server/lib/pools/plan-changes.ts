import { isDeepStrictEqual } from 'node:util';
import { taskDefinition, type Item, type Pool, type Task } from './contracts.js';
import { coordinator, protectCoordinator, reservedForLead } from './coordinator.js';
import { taskTitle } from './titles.js';

const started = (task: Item) => task.attempts > 0 || task.attempt || task.startedAt !== undefined || task.state === 'done';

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
