import { binding } from '../../native.js';
import { scriptHistoryOf } from './script-history.js';
import type * as API from '../../../contracts/lib/extension-waits/public-wait.js';
export type { PublicWait } from '../../../contracts/lib/extension-waits/public-wait.js';

export const sourceOf = binding<typeof API.sourceOf>('waits.source');
const project = binding<(row: Parameters<typeof API.toPublicWait>[0], history: typeof scriptHistoryOf) => API.PublicWait>('waits.public');
export const toPublicWait: typeof API.toPublicWait = row => project(row, scriptHistoryOf);
