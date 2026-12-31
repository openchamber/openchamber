import { binding } from '../../native.js';

const notAppliedFlag = Symbol('source-control-mutation-not-applied');
type Classification = typeof import('../../../contracts/lib/source-control/mutation-classification.js');
export const upstreamStatusOf = binding<Classification['upstreamStatusOf']>('git.upstreamStatus');
export const classifyMutationError = binding<(cause: unknown) => 'failed' | 'outcome-unknown'>('git.classifyMutation');
export function notApplied<E extends Error>(error: E): E {
  return Object.assign(error, { [notAppliedFlag]: true });
}
export function classifyNotAppliedMutationError(error: unknown) {
  return error instanceof Error && notAppliedFlag in error ? 'failed' : classifyMutationError(error);
}
