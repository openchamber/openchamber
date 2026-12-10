import { AsymmetricMatcher, type Fn, isBigInt, isFunction, isNumber, isObject, isString, isSymbol, isTypedArray, propertyOf, tagOf } from "./kinds";
import { serialize } from "./serialize";

export class Any extends AsymmetricMatcher {
  constructor(private readonly type: Fn) { super(); }
  matches<T>(other: T) {
    const t = this.type;
    if (t === String) return isString(other) || other instanceof String;
    if (t === Number) return isNumber(other) || other instanceof Number;
    if (t === Boolean) return other === true || other === false || other instanceof Boolean;
    if (t === Function) return isFunction(other);
    if (t === BigInt) return isBigInt(other);
    if (t === Symbol) return isSymbol(other);
    if (t === Object) return isObject(other);
    return other instanceof t;
  }
  describe() { return `Any<${this.type.name}>`; }
}

export class Anything extends AsymmetricMatcher {
  matches<T>(other: T) { return other !== null && other !== undefined; }
  describe() { return "Anything"; }
}

export class ObjectContaining<S extends object> extends AsymmetricMatcher {
  constructor(private readonly sample: S, private readonly inverse = false) { super(); }
  matches<T>(other: T) {
    const result = isObject(other) && Object.keys(this.sample).every((k) => k in other && equals(propertyOf(other, k), propertyOf(this.sample, k), false));
    return this.inverse ? !result : result;
  }
  describe() { return `${this.inverse ? "Not" : ""}ObjectContaining ${serialize(this.sample)}`; }
}

export class ArrayContaining extends AsymmetricMatcher {
  constructor(private readonly sample: unknown[], private readonly inverse = false) { super(); }
  matches<T>(other: T) {
    const result = Array.isArray(other) && this.sample.every((s) => other.some((o) => equals(o, s, false)));
    return this.inverse ? !result : result;
  }
  describe() { return `${this.inverse ? "Not" : ""}ArrayContaining ${serialize(this.sample)}`; }
}

export class StringContaining extends AsymmetricMatcher {
  constructor(private readonly sample: string, private readonly inverse = false) { super(); }
  matches<T>(other: T) { const r = isString(other) && other.includes(this.sample); return this.inverse ? !r : r; }
  describe() { return `${this.inverse ? "Not" : ""}StringContaining ${JSON.stringify(this.sample)}`; }
}

export class StringMatching extends AsymmetricMatcher {
  constructor(private readonly pattern: RegExp | string, private readonly inverse = false) { super(); }
  matches<T>(other: T) {
    const r = isString(other) && (isString(this.pattern) ? new RegExp(this.pattern) : this.pattern).test(other);
    return this.inverse ? !r : r;
  }
  describe() { return `${this.inverse ? "Not" : ""}StringMatching ${String(this.pattern)}`; }
}

export class CloseTo extends AsymmetricMatcher {
  constructor(private readonly expected: number, private readonly digits = 2) { super(); }
  matches<T>(other: T) { return isNumber(other) && Math.abs(other - this.expected) < 10 ** -this.digits / 2; }
  describe() { return `CloseTo ${this.expected}`; }
}

export function equals<A, B>(a: A, b: B, strict: boolean, seen: Array<[unknown, unknown]> = []): boolean {
  if (b instanceof AsymmetricMatcher) return b.matches(a);
  if (a instanceof AsymmetricMatcher) return a.matches(b);
  if (Object.is(a, b)) return true;
  if (!isObject(a) || !isObject(b)) {
    return false;
  }
  for (const [x, y] of seen) if (x === a && y === b) return true;
  seen = [...seen, [a, b]];
  if (tagOf(a) !== tagOf(b)) return false;
  if (strict && Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  if (a instanceof Date && b instanceof Date) return Object.is(a.getTime(), b.getTime());
  if (a instanceof RegExp && b instanceof RegExp) return a.source === b.source && a.flags === b.flags;
  if (a instanceof Error && b instanceof Error) return a.name === b.name && a.message === b.message;
  if (a instanceof Map && b instanceof Map) {
    if (a.size !== b.size) return false;
    for (const [k, v] of a) {
      if (b.has(k)) { if (!equals(v, b.get(k), strict, seen)) return false; continue; }
      let found = false;
      for (const [k2, v2] of b) if (equals(k, k2, strict, seen) && equals(v, v2, strict, seen)) { found = true; break; }
      if (!found) return false;
    }
    return true;
  }
  if (a instanceof Set && b instanceof Set) {
    if (a.size !== b.size) return false;
    for (const v of a) {
      if (b.has(v)) continue;
      let found = false;
      for (const v2 of b) if (equals(v, v2, strict, seen)) { found = true; break; }
      if (!found) return false;
    }
    return true;
  }
  if (ArrayBuffer.isView(a) && ArrayBuffer.isView(b)) {
    const x = isTypedArray(a) ? a : null;
    const y = isTypedArray(b) ? b : null;
    if (x?.length !== y?.length) return false;
    if (x && y) for (let i = 0; i < x.length; i += 1) if (!Object.is(x[i], y[i])) return false;
    return true;
  }
  if (tagOf(a) === "URL") return String(a) === String(b);
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (strict && (i in a) !== (i in b)) return false;
      if (!equals(a[i], b[i], strict, seen)) return false;
    }
    return true;
  }
  const keysA = Object.keys(a).filter((k) => strict || propertyOf(a, k) !== undefined);
  const keysB = Object.keys(b).filter((k) => strict || propertyOf(b, k) !== undefined);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    if (!equals(propertyOf(a, k), propertyOf(b, k), strict, seen)) return false;
  }
  return true;
}

export function matchesObject<A, S>(actual: A, subset: S): boolean {
  if (subset instanceof AsymmetricMatcher) return subset.matches(actual);
  if (Array.isArray(subset)) {
    return Array.isArray(actual) && actual.length === subset.length && subset.every((s, i) => matchesObject(actual[i], s));
  }
  if (isObject(subset) && !(subset instanceof Date) && !(subset instanceof RegExp) && !(subset instanceof Map) && !(subset instanceof Set)) {
    if (!isObject(actual)) return false;
    return Object.keys(subset).every((k) => k in actual && matchesObject(propertyOf(actual, k), propertyOf(subset, k)));
  }
  return equals(actual, subset, false);
}
