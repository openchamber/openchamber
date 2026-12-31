import { isDeepStrictEqual } from 'node:util';
import { binding } from '../../native.js';
import { taskDefinition, type Pool, type Task, type Item } from './contracts.js';

type Change = {
  prior: Item | undefined;
  input: Task;
  fields: Pick<Task, 'title' | 'brief' | 'role' | 'dependsOn' | 'dependencyConditions' | 'verifies'>;
};
export const validateAssignments = binding<(pool: Pool, byKey: Map<string, Item>) => void>('squadPool.validateAssignments');
const change = binding<(pool: Pool, input: Task, source: string | undefined, seen: Set<string>, schema: typeof taskDefinition,
  equal: typeof isDeepStrictEqual) => Change | undefined>('squadPool.planChange');
export function* planChanges(pool: Pool, tasks: Task[], source?: string) {
  const seen = new Set<string>();
  for (const task of tasks) {
    const next = change(pool, task, source, seen, taskDefinition, isDeepStrictEqual);
    if (next) yield next;
  }
}
