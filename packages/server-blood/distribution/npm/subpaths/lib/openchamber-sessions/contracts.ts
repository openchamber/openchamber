import { binding } from '../../native.js';
import { isRecord as record } from '../shared/object-guards.js';

const field = binding<(value: unknown, key: string) => boolean>('core.field');

export const hasMessage = (value: unknown) => field(value, 'message');
export const hasCode = (value: unknown) => field(value, 'code');
export const hasTag = (value: unknown) => field(value, '_tag');
export const isRecord = (value: unknown) => record(value);
export const isTimestamp = binding<(value: unknown) => value is number>('core.timestamp');
