interface JsonObject {
  [key: string]: JsonValue | undefined;
}

type JsonValue = string | boolean | number | null | JsonObject | JsonValue[];

export const isNumber = (value: unknown): value is number => typeof value === 'number';
export const isString = (value: unknown): value is string => typeof value === 'string';

export function isJsonContainer(value: JsonValue | undefined): value is JsonObject | JsonValue[] {
  return typeof value === 'object' && value !== null;
}

export function isJsonObject(value: JsonValue | undefined): value is JsonObject {
  return isJsonContainer(value) && !Array.isArray(value);
}
