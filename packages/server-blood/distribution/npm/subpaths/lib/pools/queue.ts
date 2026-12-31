import { binding } from '../../native.js';
import { eligibleTasks } from '../../pool-demand.js';
import { mutationPorts, remember } from '../../pool-mutation.js';
import { lastReplyExcerpt } from '../dispatch-results/result-text.js';
import { resumeStep } from '../watch/continuation.js';
import { providerFailure } from '../watch/provider.js';
import { artifactPrompt } from './artifacts.js';
import { helpPrefix, readReport } from './contracts.js';
import { beginPass, coordinatorPrompt, memberInstructions } from './coordinator.js';
import { messagePrompt } from './messaging.js';
import { taskInputs } from './results.js';
import { parkCoordinator } from './resume.js';
import { titleInstruction } from './titles.js';
import { closeAttempt, resumeWorker } from './workers.js';
import type * as API from '../../../contracts/lib/pools/queue.js';

export { projection, taskTotals } from './projection.js';
export { dependenciesFor, dependencyMet } from './dependencies.js';
export { resourcesFor, heldResources, blockers, eligibleTasks } from '../../pool-demand.js';
export { enqueue, mutate, create, remember } from '../../pool-mutation.js';
export type { Holder, Held, Blocker } from '../../../contracts/lib/pools/queue.js';

const ports = { ...mutationPorts, remember, lastReplyExcerpt, resumeStep, providerFailure, artifactPrompt, helpPrefix,
  readReport, beginPass, coordinatorPrompt, memberInstructions, messagePrompt, taskInputs, parkCoordinator,
  titleInstruction, closeAttempt, resumeWorker, eligibleTasks };
type WithPorts<F extends typeof API.claim | typeof API.settle> =
  (api: typeof ports, ...args: Parameters<F>) => ReturnType<F>;
const take = binding<WithPorts<typeof API.claim>>('squadPool.claim');
const finish = binding<WithPorts<typeof API.settle>>('squadPool.settle');
export const claim: typeof API.claim = take.bind(null, ports);
export const settle: typeof API.settle = finish.bind(null, ports);
export const validateReport = binding<typeof API.validateReport>('squadPool.validateReport');
