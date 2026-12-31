import type { JsonObject, JsonValue } from '../../../contracts/lib/spaces/json.js';
export type { JsonObject, JsonValue } from '../../../contracts/lib/spaces/json.js';

export const isJsonObject = (value: JsonValue): value is JsonObject => value instanceof Object && !Array.isArray(value);
export const parseJson = (text: string): JsonValue => JSON.parse(text);
