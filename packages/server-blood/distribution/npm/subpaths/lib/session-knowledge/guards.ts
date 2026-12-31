import { binding } from '../../native.js';
import { asNonEmptyString, isRecord } from '../shared/object-guards.js';

const field = binding<(value: unknown, key: string) => boolean>('core.field');

export const hasMessage = (value: unknown) => field(value, 'message');
export const isNonEmptyString = (value: unknown) => asNonEmptyString(value) !== null;
export const isStoredPins = (value: unknown) => isRecord(value);
export const isSessionMetadata = (value: unknown) => isRecord(value);
export const isOpenChamberMetadata = (value: unknown) => isRecord(value);
