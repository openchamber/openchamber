export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type JsonRecord = { [key: string]: Json };

export const readJson = (text: string): Json => JSON.parse(text);
export const isRecord = (value: Json | undefined): value is JsonRecord => typeof value === 'object' && value !== null && !Array.isArray(value);
export const recordOf = (value: Json | undefined): JsonRecord => (isRecord(value) ? value : {});
export const recordsOf = (value: Json | undefined): JsonRecord[] => (Array.isArray(value) ? value.filter(isRecord) : []);
export const textOf = (value: Json | undefined): string => (typeof value === 'string' ? value : '');
