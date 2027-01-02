import { readFileSync } from 'node:fs';
import type { Json } from '../model.ts';

export type Fields = { [name: string]: Json };

export const parsed = (text: string): Json => JSON.parse(text);
export const parsedFile = (file: string): Json => parsed(readFileSync(file, 'utf8'));

export const isFields = (value: Json | undefined): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);

export const fields = (value: Json | undefined): Fields => {
  if (!isFields(value)) throw new Error(`Expected an object, got ${JSON.stringify(value)?.slice(0, 120)}`);
  return value;
};
export const rows = (value: Json | undefined): Json[] => {
  if (!Array.isArray(value)) throw new Error(`Expected a list, got ${JSON.stringify(value)?.slice(0, 120)}`);
  return value;
};
export const text = (value: Json | undefined): string => {
  if (typeof value !== 'string') throw new Error(`Expected text, got ${JSON.stringify(value)?.slice(0, 120)}`);
  return value;
};
export const count = (value: Json | undefined): number => {
  if (typeof value !== 'number') throw new Error(`Expected a number, got ${JSON.stringify(value)?.slice(0, 120)}`);
  return value;
};
