import { type Cloneable, isNumber, isString } from "./clone";

export class DateKey {
  constructor(readonly time: number) {}
}

export class BinaryKey {
  constructor(readonly bytes: Uint8Array) {}
}

export type Key = number | string | DateKey | BinaryKey | Key[];
export type KeyPath = string | readonly string[];
export type KeyInput = number | string | Date | ArrayBuffer | ArrayBufferView | readonly KeyInput[];
export type KeyOutput = number | string | Date | ArrayBuffer | KeyOutput[];

export const isNumberKey = (key: Key): key is number => Object(key) instanceof Number;
const isStringKey = (key: Key): key is string => Object(key) instanceof String;

const rank = (key: Key): number => {
  if (isNumberKey(key)) return 0;
  if (key instanceof DateKey) return 1;
  if (isStringKey(key)) return 2;
  if (key instanceof BinaryKey) return 3;
  return 4;
};

const sign = (a: number | string, b: number | string) => (a < b ? -1 : a > b ? 1 : 0);

function compareBytes(x: Uint8Array, y: Uint8Array): number {
  const length = Math.min(x.length, y.length);
  for (let i = 0; i < length; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return sign(x.length, y.length);
}

function compareLists(x: readonly Key[], y: readonly Key[]): number {
  const length = Math.min(x.length, y.length);
  for (let i = 0; i < length; i++) {
    const c = compare(x[i], y[i]);
    if (c !== 0) return c;
  }
  return sign(x.length, y.length);
}

export function compare(a: Key, b: Key): number {
  const ra = rank(a);
  const rb = rank(b);
  if (ra !== rb) return ra < rb ? -1 : 1;
  if (isNumberKey(a) && isNumberKey(b)) return sign(a, b);
  if (isStringKey(a) && isStringKey(b)) return sign(a, b);
  if (a instanceof DateKey && b instanceof DateKey) return sign(a.time, b.time);
  if (a instanceof BinaryKey && b instanceof BinaryKey) return compareBytes(a.bytes, b.bytes);
  if (Array.isArray(a) && Array.isArray(b)) return compareLists(a, b);
  return 0;
}

const copyBytes = (view: ArrayBufferView) => new Uint8Array(view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength));

export function toKey(value: Cloneable, seen: Set<object> = new Set()): Key | null {
  if (isNumber(value)) return Number.isNaN(value) ? null : value;
  if (isString(value)) return value;
  if (value instanceof Date) {
    const time = value.getTime();
    return Number.isNaN(time) ? null : new DateKey(time);
  }
  if (value instanceof ArrayBuffer) return new BinaryKey(new Uint8Array(value.slice(0)));
  if (ArrayBuffer.isView(value)) return new BinaryKey(copyBytes(value));
  if (!Array.isArray(value)) return null;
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

export function fromKey(key: Key): KeyOutput {
  if (key instanceof DateKey) return new Date(key.time);
  if (key instanceof BinaryKey) return key.bytes.slice().buffer;
  if (Array.isArray(key)) return key.map(fromKey);
  return key;
}

export function requireKey(value: Cloneable): Key {
  const key = toKey(value);
  if (key === null) throw new DOMException("The value is not a valid key.", "DataError");
  return key;
}

const IDENTIFIER = /^[\p{ID_Start}$_][\p{ID_Continue}$‌‍]*$/u;

const validPath = (path: string) => path === "" || path.split(".").every((part) => IDENTIFIER.test(part));

export function validKeyPath(path: KeyPath): boolean {
  if (isString(path)) return validPath(path);
  return path.length > 0 && path.every(validPath);
}

export function readKeyPath(path: KeyPath): KeyPath {
  const value = isString(path) ? String(path) : path.map(String);
  if (!validKeyPath(value)) throw new DOMException("The key path is not valid.", "SyntaxError");
  return value;
}

export function decodeKeyPath(value: Cloneable): KeyPath | null {
  if (value === null) return null;
  if (isString(value)) return value;
  if (Array.isArray(value)) {
    const parts = value.filter(isString);
    if (parts.length === value.length) return parts;
  }
  throw new RangeError("IndexedDB data holds a key path that is not one");
}

const MISSING = Symbol("missing");

const isObject = (value: Cloneable): boolean => Object(value) === value;

function ownValue(owner: Cloneable, name: string): Cloneable | typeof MISSING {
  if (!isObject(owner)) return MISSING;
  const descriptor = Object.getOwnPropertyDescriptor(owner, name);
  if (!descriptor) return MISSING;
  return descriptor.get ? descriptor.get.call(owner) : descriptor.value;
}

function step(current: Cloneable, part: string): Cloneable | typeof MISSING {
  if (isString(current) && part === "length") return current.length;
  if (Array.isArray(current) && part === "length") return current.length;
  if (current instanceof File && part === "name") return current.name;
  if (current instanceof File && part === "lastModified") return current.lastModified;
  if (current instanceof Blob && part === "size") return current.size;
  if (current instanceof Blob && part === "type") return current.type;
  return ownValue(current, part);
}

function evaluate(value: Cloneable, path: string): Cloneable | typeof MISSING {
  if (path === "") return value;
  let current: Cloneable = value;
  for (const part of path.split(".")) {
    const next = step(current, part);
    if (next === MISSING) return MISSING;
    current = next;
  }
  return current;
}

export function extractKey(value: Cloneable, path: KeyPath, multiEntry = false): Key | null | undefined {
  if (!isString(path)) {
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

export function canInject(value: Cloneable, path: string): boolean {
  const parts = path.split(".");
  let current: Cloneable = value;
  for (const part of parts.slice(0, -1)) {
    if (!isObject(current)) return false;
    const next = ownValue(current, part);
    if (next === MISSING) return true;
    current = next;
  }
  return isObject(current);
}

const define = (owner: Cloneable, name: string, value: Cloneable) =>
  Object.defineProperty(owner, name, { value, writable: true, enumerable: true, configurable: true });

export function inject(value: Cloneable, path: string, key: KeyOutput): void {
  const parts = path.split(".");
  let current: Cloneable = value;
  for (const part of parts.slice(0, -1)) {
    const next = ownValue(current, part);
    if (next === MISSING) {
      const made = {};
      define(current, part, made);
      current = made;
    } else {
      current = next;
    }
  }
  define(current, parts[parts.length - 1], key);
}

export type Bounds = { lower?: Key; upper?: Key; lowerOpen: boolean; upperOpen: boolean };

export const everything: Bounds = { lowerOpen: true, upperOpen: true };

const bounds = new WeakMap<KeyRange, Bounds>();

export class KeyRange {
  constructor(range: Bounds) {
    bounds.set(this, range);
  }

  get lower(): KeyOutput | undefined {
    const lower = bounds.get(this)?.lower;
    return lower === undefined ? undefined : fromKey(lower);
  }

  get upper(): KeyOutput | undefined {
    const upper = bounds.get(this)?.upper;
    return upper === undefined ? undefined : fromKey(upper);
  }

  get lowerOpen(): boolean {
    return bounds.get(this)?.lowerOpen ?? false;
  }

  get upperOpen(): boolean {
    return bounds.get(this)?.upperOpen ?? false;
  }

  includes(value: KeyInput): boolean {
    return inRange(bounds.get(this) ?? everything, requireKey(value));
  }

  static only(value: KeyInput): KeyRange {
    const key = requireKey(value);
    return new KeyRange({ lower: key, upper: key, lowerOpen: false, upperOpen: false });
  }

  static lowerBound(value: KeyInput, open = false): KeyRange {
    return new KeyRange({ lower: requireKey(value), lowerOpen: Boolean(open), upperOpen: true });
  }

  static upperBound(value: KeyInput, open = false): KeyRange {
    return new KeyRange({ upper: requireKey(value), lowerOpen: true, upperOpen: Boolean(open) });
  }

  static bound(lower: KeyInput, upper: KeyInput, lowerOpen = false, upperOpen = false): KeyRange {
    const low = requireKey(lower);
    const high = requireKey(upper);
    const order = compare(low, high);
    if (order > 0 || (order === 0 && (lowerOpen || upperOpen))) throw new DOMException("The lower bound is above the upper bound.", "DataError");
    return new KeyRange({ lower: low, upper: high, lowerOpen: Boolean(lowerOpen), upperOpen: Boolean(upperOpen) });
  }
}

export type KeyQuery = KeyInput | KeyRange | null | undefined;

export function rangeOf(query: KeyQuery, optional: boolean): Bounds {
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
