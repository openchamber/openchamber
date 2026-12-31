import { isString } from '../shared/guards.js';
export { isString, isPlainObject } from '../shared/guards.js';
export declare function readTrimmedString(value: Parameters<typeof isString>[0]): string;
declare function isFiniteNumber(value: unknown): value is number;
export declare function readFiniteNumber(value: Parameters<typeof isFiniteNumber>[0]): number | null;
export declare function readEnv(name: string): string;
