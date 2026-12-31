import type * as Inputs from '../../../contracts/lib/notifications/inputs.js';

export { isString, isNumber } from '../shared/object-guards.js';
export const isJsonObject = (value: unknown): value is object => value !== null && typeof value === 'object';
export const isSessionRecords = (value: unknown) => isJsonObject(value);
export const isRequestBodyObject = (value: unknown) => isJsonObject(value);
export const hasErrorMessage: typeof Inputs.hasErrorMessage = (value): value is { message?: unknown } => isJsonObject(value) || typeof value === 'function';
export const hasErrorProperties: typeof Inputs.hasErrorProperties = (value): value is Inputs.NotificationFailure => hasErrorMessage(value);
export const hasStatusCode = (value: unknown) => isJsonObject(value) && 'statusCode' in value && typeof value.statusCode === 'number';
export const isIncludesMessage: typeof Inputs.isIncludesMessage = (value): value is { includes: CallableFunction } => typeof value === 'string'
  || (hasErrorMessage(value) && 'includes' in value && typeof value.includes === 'function');
