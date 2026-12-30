import { isPlainObject } from './object-guards.js';
import type { JsonObject, JsonValue } from './json-values.js';

export const parseJsonValueTree = (value: unknown): { value: JsonValue } | null => {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return { value };
  if (typeof value === 'number') return Number.isFinite(value) ? { value } : null;
  if (Array.isArray(value)) {
    const result: JsonValue[] = [];
    for (const item of value) {
      const parsed = parseJsonValueTree(item);
      if (!parsed) continue;
      result.push(parsed.value);
    }
    return { value: result };
  }
  if (isPlainObject(value)) {
    const result: JsonObject = {};
    for (const [key, item] of Object.entries(value)) {
      const parsed = parseJsonValueTree(item);
      if (parsed) result[key] = parsed.value;
    }
    return { value: result };
  }
  return null;
};

export const parseJsonValue = (value: unknown): JsonValue | null => {
  const parsed = parseJsonValueTree(value);
  return parsed ? parsed.value : null;
};

export const parseJsonRecord = (value: unknown): JsonObject | null => {
  if (!isPlainObject(value)) return null;
  const result: JsonObject = {};
  for (const [key, item] of Object.entries(value)) {
    const parsed = parseJsonValueTree(item);
    if (parsed) result[key] = parsed.value;
  }
  return result;
};

export const parseJsonString = (value: unknown): string | null => (typeof value === 'string' && value.length > 0 ? value : null);

export const parseJsonNumber = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

export const parseJsonBoolean = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);

export const parseJsonArray = (value: unknown): JsonValue[] | null => {
  if (!Array.isArray(value)) return null;
  const result: JsonValue[] = [];
  for (const item of value) {
    const parsed = parseJsonValueTree(item);
    if (parsed) result.push(parsed.value);
  }
  return result;
};

export const parseJsonText = (text: string): JsonValue | null => {
  try {
    return parseJsonValue(JSON.parse(text));
  } catch {
    return null;
  }
};

export const parseQueryString = (value: unknown): string | null => {
  if (typeof value === 'string' && value.length > 0) return value;
  if (!Array.isArray(value)) return null;
  for (const entry of value) {
    if (typeof entry === 'string' && entry.length > 0) return entry;
  }
  return null;
};
