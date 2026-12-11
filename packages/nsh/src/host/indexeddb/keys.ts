// IndexedDB keys, key paths and key ranges for the host IndexedDB, as the spec defines
// them: a key is a number (not NaN), a date (a valid one), a string, binary (an
// ArrayBuffer or a view's bytes) or an array of keys, and keys order number < date <
// string < binary < array, strings by code unit.

export class DateKey {
  constructor(readonly time: number) {}
}

export class BinaryKey {
  constructor(readonly bytes: Uint8Array) {}
}

export type Key = number | string | DateKey | BinaryKey | Key[];
export type KeyPath = string | string[];

const rank = (key: Key): number => {
  if (typeof key === "number") return 0;
  if (key instanceof DateKey) return 1;
  if (typeof key === "string") return 2;
  if (key instanceof BinaryKey) return 3;
  return 4;
};

const sign = (a: number | string, b: number | string) => (a < b ? -1 : a > b ? 1 : 0);

export function compare(a: Key, b: Key): number {
  const ra = rank(a);
  const rb = rank(b);
  if (ra !== rb) return ra < rb ? -1 : 1;
  if (typeof a === "number" || typeof a === "string") return sign(a, b as typeof a);
  if (a instanceof DateKey) return sign(a.time, (b as DateKey).time);
  if (a instanceof BinaryKey) {
    const x = a.bytes;
    const y = (b as BinaryKey).bytes;
    const length = Math.min(x.length, y.length);
    for (let i = 0; i < length; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
    return sign(x.length, y.length);
  }
  const x = a as Key[];
  const y = b as Key[];
  const length = Math.min(x.length, y.length);
  for (let i = 0; i < length; i++) {
    const c = compare(x[i], y[i]);
    if (c !== 0) return c;
  }
  return sign(x.length, y.length);
}

/** The key a value is, or null when it is no valid key. */
export function toKey(value: unknown, seen: Set<object> = new Set()): Key | null {
  if (typeof value === "number") return Number.isNaN(value) ? null : value;
  if (typeof value === "string") return value;
  if (value instanceof Date) {
    const time = value.getTime();
    return Number.isNaN(time) ? null : new DateKey(time);
  }
  if (value instanceof ArrayBuffer) return new BinaryKey(new Uint8Array(value.slice(0)));
  if (ArrayBuffer.isView(value)) return new BinaryKey(new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) as ArrayBuffer));
  if (Array.isArray(value)) {
    if (seen.has(value)) return null;
    seen.add(value);
    const keys: Key[] = [];
    for (let i = 0; i < value.length; i++) {
      if (!Object.prototype.hasOwnProperty.call(value, i)) return null;
      const key = toKey(value[i], seen);
      if (key === null) return null;
      keys.push(key);
    }
    return keys;
  }
  return null;
}

/** A key as callers see it: a Date, an ArrayBuffer or an array for the compound kinds. */
export function fromKey(key: Key): unknown {
  if (typeof key === "number" || typeof key === "string") return key;
  if (key instanceof DateKey) return new Date(key.time);
  if (key instanceof BinaryKey) return key.bytes.slice().buffer;
  return key.map(fromKey);
}

export function requireKey(value: unknown): Key {
  const key = toKey(value);
  if (key === null) throw new DOMException("The value is not a valid key.", "DataError");
  return key;
}

const IDENTIFIER = /^[\p{ID_Start}$_][\p{ID_Continue}$‌‍]*$/u;

const validPath = (path: string) => path === "" || path.split(".").every((part) => IDENTIFIER.test(part));

export function validKeyPath(path: unknown): path is KeyPath {
  if (typeof path === "string") return validPath(path);
  return Array.isArray(path) && path.length > 0 && path.every((part) => typeof part === "string" && validPath(part));
}

/** The key path a caller passes, as stored: a string, or a copy of a list of strings. */
export function readKeyPath(path: unknown): KeyPath {
  const value = Array.isArray(path) ? path.map(String) : String(path);
  if (!validKeyPath(value)) throw new DOMException("The key path is not valid.", "SyntaxError");
  return value;
}

const MISSING = Symbol("missing");

function evaluate(value: unknown, path: string): unknown {
  if (path === "") return value;
  let current: unknown = value;
  for (const part of path.split(".")) {
    if (typeof current === "string" && part === "length") current = current.length;
    else if (Array.isArray(current) && part === "length") current = current.length;
    else if (current instanceof Blob && (part === "size" || part === "type")) current = current[part];
    else if (current instanceof File && (part === "name" || part === "lastModified")) current = part === "name" ? current.name : current.lastModified;
    else if (current !== null && typeof current === "object" && Object.prototype.hasOwnProperty.call(current, part)) current = (current as Record<string, unknown>)[part];
    else return MISSING;
  }
  return current;
}

/**
 * The key `path` gives in `value`: the key, `undefined` when the path does not reach a
 * value, or `null` when it reaches one that is no valid key. With `multiEntry`, an array
 * gives its valid keys, once each, as an array of keys.
 */
export function extractKey(value: unknown, path: KeyPath, multiEntry = false): Key | null | undefined {
  if (Array.isArray(path)) {
    const keys: Key[] = [];
    for (const part of path) {
      const found = evaluate(value, part);
      if (found === MISSING) return undefined;
      const key = toKey(found);
      if (key === null) return null;
      keys.push(key);
    }
    return keys;
  }
  const found = evaluate(value, path);
  if (found === MISSING) return undefined;
  if (multiEntry && Array.isArray(found)) {
    const keys: Key[] = [];
    for (const item of found) {
      const key = toKey(item);
      if (key !== null && !keys.some((known) => compare(known, key) === 0)) keys.push(key);
    }
    return keys;
  }
  return toKey(found);
}

/** Whether a generated key could be set at `path` in `value` (the spec's injection check). */
export function canInject(value: unknown, path: string): boolean {
  const parts = path.split(".");
  let current: unknown = value;
  for (const part of parts.slice(0, -1)) {
    if (current === null || typeof current !== "object") return false;
    if (!Object.prototype.hasOwnProperty.call(current, part)) return true;
    current = (current as Record<string, unknown>)[part];
  }
  return current !== null && typeof current === "object";
}

/** Sets a generated key at `path` in `value`, making the objects on the way. */
export function inject(value: unknown, path: string, key: unknown): void {
  const parts = path.split(".");
  let current = value as Record<string, unknown>;
  for (const part of parts.slice(0, -1)) {
    if (!Object.prototype.hasOwnProperty.call(current, part)) current[part] = {};
    current = current[part] as Record<string, unknown>;
  }
  current[parts[parts.length - 1]] = key;
}

export type Bounds = { lower?: Key; upper?: Key; lowerOpen: boolean; upperOpen: boolean };

const bounds = new WeakMap<KeyRange, Bounds>();

export class KeyRange {
  constructor(range: Bounds) {
    bounds.set(this, range);
  }

  get lower(): unknown {
    const lower = bounds.get(this)?.lower;
    return lower === undefined ? undefined : fromKey(lower);
  }

  get upper(): unknown {
    const upper = bounds.get(this)?.upper;
    return upper === undefined ? undefined : fromKey(upper);
  }

  get lowerOpen(): boolean {
    return bounds.get(this)?.lowerOpen ?? false;
  }

  get upperOpen(): boolean {
    return bounds.get(this)?.upperOpen ?? false;
  }

  includes(value: unknown): boolean {
    return inRange(bounds.get(this) ?? everything, requireKey(value));
  }

  static only(value: unknown): KeyRange {
    const key = requireKey(value);
    return new KeyRange({ lower: key, upper: key, lowerOpen: false, upperOpen: false });
  }

  static lowerBound(value: unknown, open = false): KeyRange {
    return new KeyRange({ lower: requireKey(value), lowerOpen: Boolean(open), upperOpen: true });
  }

  static upperBound(value: unknown, open = false): KeyRange {
    return new KeyRange({ upper: requireKey(value), lowerOpen: true, upperOpen: Boolean(open) });
  }

  static bound(lower: unknown, upper: unknown, lowerOpen = false, upperOpen = false): KeyRange {
    const low = requireKey(lower);
    const high = requireKey(upper);
    const order = compare(low, high);
    if (order > 0 || (order === 0 && (lowerOpen || upperOpen))) throw new DOMException("The lower bound is above the upper bound.", "DataError");
    return new KeyRange({ lower: low, upper: high, lowerOpen: Boolean(lowerOpen), upperOpen: Boolean(upperOpen) });
  }
}

export const everything: Bounds = { lowerOpen: true, upperOpen: true };

/** The bounds a query (a key range, a key, or nothing when `optional`) selects. */
export function rangeOf(query: unknown, optional: boolean): Bounds {
  if (query instanceof KeyRange) return bounds.get(query) ?? everything;
  if (query === undefined || query === null) {
    if (optional) return everything;
    throw new DOMException("No key or key range was given.", "DataError");
  }
  const key = requireKey(query);
  return { lower: key, upper: key, lowerOpen: false, upperOpen: false };
}

export function aboveLower(range: Bounds, key: Key): boolean {
  if (range.lower === undefined) return true;
  const c = compare(key, range.lower);
  return range.lowerOpen ? c > 0 : c >= 0;
}

export function belowUpper(range: Bounds, key: Key): boolean {
  if (range.upper === undefined) return true;
  const c = compare(key, range.upper);
  return range.upperOpen ? c < 0 : c <= 0;
}

export const inRange = (range: Bounds, key: Key): boolean => aboveLower(range, key) && belowUpper(range, key);
