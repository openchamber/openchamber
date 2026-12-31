import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/opencode/lifecycle-filesystem.js';

type State = Parameters<typeof API.readManagedLaunch>[0];
const query = binding<{
  (state: State, op: 'launch'): ReturnType<typeof API.readManagedLaunch>;
  (state: State, op: 'shared' | 'preflight', shared?: boolean, skip?: boolean): boolean;
}>('core.catalogLifecycle');
export const readManagedLaunch: typeof API.readManagedLaunch = state => query(state, 'launch');
export const sharesLocalFilesystem: typeof API.sharesLocalFilesystem = (state, shared, skip) => query(state, 'shared', shared, skip);
export const readManagedPreflight: typeof API.readManagedPreflight = async (state, current) => {
  const check = current();
  return !!check && query(state, 'preflight') && await check && current() === check && query(state, 'preflight');
};
