import type { Json } from '../types.ts';

export type JsonObject = { [key: string]: Json };

export const isObject = (value: Json | undefined): value is JsonObject => typeof value === 'object' && value !== null && !Array.isArray(value);
export const parseJson = (text: string): Json => JSON.parse(text);
export const objectOf = (text: string): JsonObject => {
  const value = parseJson(text);
  if (!isObject(value)) throw new Error(`expected a JSON object, got ${text.slice(0, 80)}`);
  return value;
};
export const cloneJson = <T>(value: T): T => JSON.parse(JSON.stringify(value));
export const sameJson = (a: Json | undefined, b: Json | undefined): boolean => JSON.stringify(a) === JSON.stringify(b);
