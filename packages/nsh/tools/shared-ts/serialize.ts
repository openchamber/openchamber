import { AsymmetricMatcher, isBigInt, isBoolean, isFunction, isNumber, isReference, isString, isSymbol, isTypedArray, mockStateOf, propertyOf, tagOf } from "./kinds";

const MAX_INLINE = 2000;

export const UNSTABLE = "<unstable>";

export function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function encodePrimitive<T>(value: T): string {
  if (value === undefined) return "undefined";
  if (value === null) return "null";
  if (isString(value)) return JSON.stringify(value);
  if (isNumber(value)) {
    if (Object.is(value, -0)) return "-0";
    return Number.isFinite(value) ? JSON.stringify(value) : String(value);
  }
  if (isBigInt(value)) return `${value}n`;
  if (isBoolean(value)) return String(value);
  if (isSymbol(value)) return `Symbol(${value.description ?? ""})`;
  return String(value);
}

function encode<T>(value: T, seen: Set<object>): string {
  if (!isReference(value)) return encodePrimitive(value);
  if (isFunction(value)) {
    const mockState = mockStateOf(value);
    if (mockState) return `[mock calls=${encode(mockState.calls, seen)}]`;
    return "[Function]";
  }
  const object = value;
  if (seen.has(object)) return "[Circular]";
  seen.add(object);
  try {
    if (object instanceof AsymmetricMatcher) return `[${object.describe()}]`;
    if (Array.isArray(object)) {
      const parts: string[] = [];
      for (let i = 0; i < object.length; i += 1) parts.push(i in object ? encode(object[i], seen) : "<hole>");
      return `[${parts.join(",")}]`;
    }
    const tag = tagOf(object);
    if (object instanceof Date) return `Date(${Number.isNaN(object.getTime()) ? "Invalid" : object.toISOString()})`;
    if (object instanceof RegExp) return `/${object.source}/${object.flags}`;
    if (object instanceof Error) return `${object.name}(${JSON.stringify(object.message)})`;
    if (object instanceof Map) return `Map{${[...object.entries()].map(([k, v]) => `${encode(k, seen)}=>${encode(v, seen)}`).join(",")}}`;
    if (object instanceof Set) return `Set{${[...object].map((v) => encode(v, seen)).join(",")}}`;
    if (ArrayBuffer.isView(object)) return `${tag}[${isTypedArray(object) ? Array.from<number | bigint>(object).join(",") : ""}]`;
    if (object instanceof ArrayBuffer) return `ArrayBuffer[${Array.from(new Uint8Array(object)).join(",")}]`;
    if (object instanceof Promise) return "Promise";
    if (tag === "URL" || tag === "URLSearchParams") return `${tag}(${String(object)})`;
    const proto = Object.getPrototypeOf(object);
    const prefix = proto === null || proto === Object.prototype ? "" : "Instance";
    const keys = Object.keys(object);
    return `${prefix}{${keys.map((k) => `${JSON.stringify(k)}:${encode(propertyOf(object, k), seen)}`).join(",")}}`;
  } finally {
    seen.delete(object);
  }
}

export function serialize<T>(value: T): string {
  const text = encode(value, new Set());
  return text.length <= MAX_INLINE ? text : `#${text.length}:${fnv1a(text)}:${text.slice(0, 200)}`;
}

let values: string[] | null = null;

export function beginCase(): string[] {
  values = [];
  return values;
}

export function endCase(): void {
  values = null;
}

export function record<T>(kind: string, value: T): void {
  values?.push(`${kind} ${serialize(value)}`);
}
