import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/opencode/hmr-state-runtime.js';
export type * from '../../../contracts/lib/opencode/hmr-state-runtime.js';

type Actions = ReturnType<typeof API.createHmrStateRuntime>;
type Dependencies = API.HmrStateDependencies;
const state = binding<{
  (deps: Dependencies, mode: 'get'): API.HmrState;
  (deps: Dependencies, mode: 'user', input: API.HmrState): string | null;
  (deps: Dependencies, mode: 'ensure', input: API.HmrState): void;
  (deps: Dependencies, mode: 'sync', input: API.HmrState, current: API.HmrRuntimeState): void;
  (deps: Dependencies, mode: 'resolve', input: API.HmrAuthState): ReturnType<Actions['resolveOpenCodeAuthFromState']>;
  (deps: Dependencies, mode: 'restore', input: API.HmrAuthState): API.HmrRuntimeState;
}>('core.hmrState');
export const createHmrStateRuntime: typeof API.createHmrStateRuntime = deps => ({
  getOrCreateHmrState: () => state(deps, 'get'),
  ensureUserProvidedOpenCodePassword: input => state(deps, 'ensure', input),
  getUserProvidedOpenCodePassword: input => state(deps, 'user', input),
  resolveOpenCodeAuthFromState: input => state(deps, 'resolve', input),
  syncStateFromRuntime: (input, current) => state(deps, 'sync', input, current),
  restoreRuntimeFromState: input => state(deps, 'restore', input),
});
