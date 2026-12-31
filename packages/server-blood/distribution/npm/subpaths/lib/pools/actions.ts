import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/pools/actions.js';

export const squadActions: typeof API.squadActions = binding<() => typeof API.squadActions>('core.squadDefinitions')();
