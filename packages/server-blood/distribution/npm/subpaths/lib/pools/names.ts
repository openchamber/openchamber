import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/pools/names.js';

const label = binding<(value: string, kind: 'shown' | 'stored' | 'evidence' | 'note') => string>('pools.label');
export const shownId: typeof API.shownId = id => label(id, 'shown');
export const storedId: typeof API.storedId = id => label(id, 'stored');
export const shownEvidenceId: typeof API.shownEvidenceId = id => label(id, 'evidence');
export const shownNote: typeof API.shownNote = text => label(text, 'note');
export const shown: typeof API.shown = ({ poolId, ...rest }) => ({ squadId: shownId(poolId), ...rest });
