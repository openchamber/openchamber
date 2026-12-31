import { binding } from '../../native.js';
import type * as State from '../../../contracts/lib/projects/scheduled-task-state.js';

export const MAX_BRANCH_LENGTH = 200;
export const hasStateFields: typeof State.hasStateFields = (value): value is import('./contracts.js').ScheduledTaskStatePatch =>
  value !== null && typeof value === 'object';
export const clampLength: typeof State.clampLength = (text, max) => text.length > max ? text.slice(0, max) : text;
export const normalizeState = binding<typeof State.normalizeState>('spaces.scheduleState');
export const keepServerOwnedState = binding<typeof State.keepServerOwnedState>('spaces.scheduleMerge');
