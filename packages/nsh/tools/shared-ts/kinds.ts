export type Fn = (...args: any[]) => any;

export type Kind = "string" | "number" | "bigint" | "boolean" | "symbol" | "undefined" | "object" | "function";

const PRIMITIVE_KINDS = new Map<string, Kind>([
  ["[object String]", "string"],
  ["[object Number]", "number"],
  ["[object BigInt]", "bigint"],
  ["[object Boolean]", "boolean"],
  ["[object Symbol]", "symbol"],
  ["[object Undefined]", "undefined"],
  ["[object Null]", "object"],
]);

export function isReference<T>(value: T): value is T & object {
  return Object(value) === value;
}

export function kindOf<T>(value: T): Kind {
  if (isReference(value)) return value instanceof Function ? "function" : "object";
  return PRIMITIVE_KINDS.get(Object.prototype.toString.call(value)) ?? "object";
}

export const isString = <T>(value: T): value is T & string => kindOf(value) === "string";
export const isNumber = <T>(value: T): value is T & number => kindOf(value) === "number";
export const isBigInt = <T>(value: T): value is T & bigint => kindOf(value) === "bigint";
export const isBoolean = <T>(value: T): value is T & boolean => value === true || value === false;
export const isSymbol = <T>(value: T): value is T & symbol => kindOf(value) === "symbol";
export const isFunction = <T>(value: T): value is T & Fn => kindOf(value) === "function";
export const isObject = <T>(value: T): value is T & object => kindOf(value) === "object" && value !== null;

export function tagOf<T>(value: T): string {
  return Object.prototype.toString.call(value).slice(8, -1);
}

export function propertyOf<T>(target: T, key: PropertyKey): T {
  // SAFETY: callers pass a value that is neither null nor undefined, so reading any key is defined; the runner treats what it reads as opaquely as the target.
  return (target as Readonly<Record<PropertyKey, T>>)[key];
}

export type TypedArray = Int8Array | Uint8Array | Uint8ClampedArray | Int16Array | Uint16Array | Int32Array | Uint32Array | Float32Array | Float64Array | BigInt64Array | BigUint64Array;

export const isTypedArray = (view: ArrayBufferView): view is TypedArray => !(view instanceof DataView);

export abstract class AsymmetricMatcher {
  abstract matches<T>(other: T): boolean;
  abstract describe(): string;
}

export interface MockResult {
  type: "return" | "throw";
  value: unknown;
}

export interface MockState {
  calls: unknown[][];
  results: MockResult[];
  instances: unknown[];
  lastCall?: unknown[];
}

const mockStates = new WeakMap<object, MockState>();

export function registerMockState(state: MockState): void {
  mockStates.set(state, state);
}

export function mockStateOf<T>(value: T): MockState | undefined {
  if (value === null || value === undefined) return undefined;
  const candidate = propertyOf(value, "mock");
  return isReference(candidate) ? mockStates.get(candidate) : undefined;
}
