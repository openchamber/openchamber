import { binding } from '../../native.js';
import type * as Loops from '../../../contracts/lib/projects/loop-task-adoption.js';

const spread = <A extends object, B extends object>(a: A, b?: B) => ({ ...a, ...b });
type WithSpread<F extends typeof Loops.adoptLoopDefinition | typeof Loops.holdUnapprovedLoops> =
  (...args: [...Parameters<F>, typeof spread]) => ReturnType<F>;
const adopt = binding<WithSpread<typeof Loops.adoptLoopDefinition>>('spaces.loopAdopt');
const hold = binding<WithSpread<typeof Loops.holdUnapprovedLoops>>('spaces.loopHold');
export const isRunInProgress = binding<typeof Loops.isRunInProgress>('spaces.loopActive');
export const loopAdoptionGuard = binding<typeof Loops.loopAdoptionGuard>('spaces.loopGuard');
export const adoptLoopDefinition: typeof Loops.adoptLoopDefinition = (task, loop, owned) => adopt(task, loop, owned, spread);
export const holdUnapprovedLoops: typeof Loops.holdUnapprovedLoops = (loops, approvals, held) => hold(loops, approvals, held, spread);
