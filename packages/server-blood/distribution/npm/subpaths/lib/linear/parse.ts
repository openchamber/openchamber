import { binding } from '../../native.js';
import { isString } from '../shared/guards.js';
import type * as API from '../../../contracts/lib/linear/parse.js';
export { isString, isPlainObject } from '../shared/guards.js';

export const readFiniteNumber = binding<typeof API.readFiniteNumber>('linear.finite');
export const readTrimmedString: typeof API.readTrimmedString = value => isString(value) ? value.trim() : '';
export const readEnv = (name: string) => process.env[name]?.trim() ?? '';
