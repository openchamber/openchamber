import { randomUUID } from 'node:crypto';
import { binding } from './native.js';
import { createMessageId } from './lib/dispatch-results/message.js';
import { answerInput, changes, createInput, decisionInput, enqueueInput, resolutionInput } from './lib/pools/contracts.js';
import { alertLead, NoCoordinatorProgress } from './lib/pools/coordinator.js';
import { parseSquadInput } from './lib/pools/input.js';
import { readdressPending, sendMessage } from './lib/pools/messaging.js';
import { shownId } from './lib/pools/names.js';
import { planChanges, validateAssignments } from './lib/pools/plan-changes.js';
import { resumeStopped, stopSquad } from './lib/pools/resume.js';
import { completionNote, resultLabel } from './lib/pools/results.js';
import type * as API from '../contracts/lib/pools/queue.js';

export const mutationPorts = {
  answerInput, changes, createInput, decisionInput, enqueueInput, resolutionInput, parseSquadInput, randomUUID,
  pid: process.pid, createMessageId, NoCoordinatorProgress, shownId, planChanges, validateAssignments,
  sendMessage, readdressPending, completionNote, resultLabel, resumeStopped, stopSquad, alertLead,
};
type WithPorts<F extends typeof API.create | typeof API.enqueue | typeof API.mutate> =
  (ports: typeof mutationPorts, ...args: Parameters<F>) => ReturnType<F>;
const createPool = binding<WithPorts<typeof API.create>>('squadPool.create');
const enqueueTasks = binding<WithPorts<typeof API.enqueue>>('squadPool.enqueue');
const apply = binding<WithPorts<typeof API.mutate>>('squadPool.mutate');
export const create: typeof API.create = createPool.bind(null, mutationPorts);
export const enqueue: typeof API.enqueue = enqueueTasks.bind(null, mutationPorts);
export const mutate: typeof API.mutate = apply.bind(null, mutationPorts);
export const remember = binding<typeof API.remember>('squadPool.remember');
