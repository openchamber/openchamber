import type { JsonObject, JsonValue } from './contracts.js';
import { isRecord } from '../shared/object-guards.js';
export { isString } from '../shared/object-guards.js';

const objectLike = <T>(value: T): value is T & object => Object(value) === value;

export const hasErrorCode = <T>(value: T) => objectLike(value) && 'code' in value;
export const hasErrorMessage = <T>(value: T) => objectLike(value) && 'message' in value;
export const hasErrorName = <T>(value: T) => objectLike(value) && 'name' in value;
export const hasStatusCode = <T>(value: T) => objectLike(value) && 'statusCode' in value;

export function isJsonContainer(value: JsonValue | undefined): value is JsonObject | JsonValue[] {
  return Array.isArray(value) || isRecord(value);
}

export function isJsonObject(value: JsonValue | undefined): value is JsonObject {
  return isJsonContainer(value) && !Array.isArray(value);
}
