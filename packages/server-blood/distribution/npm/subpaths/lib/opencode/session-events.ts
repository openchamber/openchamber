import { binding } from '../../native.js';
import { hasProperties, isRecord, isString } from '../shared/object-guards.js';
import type * as API from '../../../contracts/lib/opencode/session-events.js';
export type * from '../../../contracts/lib/opencode/session-events.js';

export const isEventObject: typeof API.isEventObject = (value): value is API.EventFields => isRecord(value) || Array.isArray(value);
export const eventFields: typeof API.eventFields = value => hasProperties(value) ? value : undefined;
export const isFiniteNumber: typeof API.isFiniteNumber = (value): value is number => Number.isFinite(value);
export const readRequestId: typeof API.readRequestId = value => isString(value) ? value.trim() : '';
const extract = binding<(value: Parameters<typeof API.extractSessionStatusUpdate>[0], trim: typeof readRequestId) =>
  ReturnType<typeof API.extractSessionStatusUpdate>>('core.statusFields');
export const extractSessionStatusUpdate: typeof API.extractSessionStatusUpdate = input => extract(input, readRequestId);
