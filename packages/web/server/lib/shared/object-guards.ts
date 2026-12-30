export function isPlainObject<Value extends object>(value: Value): boolean;
export function isPlainObject(value: unknown): value is Record<string, unknown>;
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object'
    && value !== null
    && !Array.isArray(value)
    && Object.getPrototypeOf(value) === Object.prototype;
}

export const isString = (value: unknown): value is string => typeof value === 'string';

export const asNonEmptyString = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
};

export const isBoolean = (value: unknown): value is boolean => value === true || value === false;

export const isNumber = (value: unknown): value is number => typeof value === 'number';

export const isInteger = (value: unknown): value is number => Number.isInteger(value);

export const isSafeInteger = (value: unknown): value is number => Number.isSafeInteger(value);

export function isRecord<Value extends object>(value: Value): boolean;
export function isRecord(value: unknown): value is Record<string, unknown>;
export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

export const isPresent = <Value>(value: Value): value is NonNullable<Value> => Boolean(value);

export const hasProperties = <Value>(value: Value): value is Value & Readonly<Record<string, unknown>> => value != null;

export const hasExactKeys = <Value extends object>(value: Value, required: string[], optional: string[] = []) => {
  const keys = Object.keys(value);
  return required.every((key) => keys.includes(key))
    && keys.every((key) => required.includes(key) || optional.includes(key));
};
