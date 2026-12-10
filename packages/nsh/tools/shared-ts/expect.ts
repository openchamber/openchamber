import { equals, matchesObject, Any, Anything, ArrayContaining, CloseTo, ObjectContaining, StringContaining, StringMatching } from "./equality";
import { AssertionError, Unsupported } from "./errors";
import { AsymmetricMatcher, type Fn, isFunction, isNumber, isObject, isReference, isString, kindOf, type MockState, mockStateOf, propertyOf } from "./kinds";
import { record, serialize } from "./serialize";

export function describeError<T>(error: T): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return serialize(error);
}

function throwMatches<E, X>(error: E, expected: X): boolean {
  if (expected === undefined || expected === null) return true;
  const message = error instanceof Error ? error.message : String(error);
  if (isString(expected)) return message.includes(expected);
  if (expected instanceof RegExp) return expected.test(message);
  if (isFunction(expected)) return error instanceof expected;
  if (expected instanceof Error) return message === expected.message;
  if (expected instanceof AsymmetricMatcher) return expected.matches(error);
  if (isObject(expected)) return matchesObject(error, expected);
  return false;
}

type Mode = "none" | "resolves" | "rejects";

interface Subject {
  actual: unknown;
  negate: boolean;
  mode: Mode;
}

function check(subject: Subject, pass: boolean, what: string) {
  if (pass === subject.negate) throw new AssertionError(`expected ${serialize(subject.actual)} ${subject.negate ? "not " : ""}${what}`);
}

function callsOf<T>(actual: T): MockState {
  const state = mockStateOf(actual);
  if (!state) throw new AssertionError("expected a mock function");
  return state;
}

function isEmpty<T>(value: T): boolean {
  if (value === "") return true;
  if (Array.isArray(value)) return value.length === 0;
  if (value instanceof Map || value instanceof Set) return value.size === 0;
  return isObject(value) && Object.keys(value).length === 0;
}

function hasProperty<T>(actual: T, path: string | string[], rest: unknown[]): boolean {
  const parts = Array.isArray(path) ? path : path.replace(/\[(\d+)\]/g, ".$1").split(".");
  let target = actual;
  for (const part of parts) {
    if (isReference(target) && part in target) target = propertyOf(target, part);
    else if (isString(target) && part === "length") target = propertyOf(target, part);
    else return false;
  }
  return rest.length === 0 || equals(target, rest[0], false);
}

function lengthOf<T>(value: T) {
  return value === null || value === undefined ? undefined : propertyOf(value, "length");
}

type Matcher = (subject: Subject, ...args: any[]) => void;

const MATCHERS = new Map<string, Matcher>([
  ["toBe", (s, e) => check(s, Object.is(s.actual, e), `to be ${serialize(e)}`)],
  ["toEqual", (s, e) => check(s, equals(s.actual, e, false), `to equal ${serialize(e)}`)],
  ["toStrictEqual", (s, e) => check(s, equals(s.actual, e, true), `to strictly equal ${serialize(e)}`)],
  ["toMatchObject", (s, e) => check(s, matchesObject(s.actual, e), `to match ${serialize(e)}`)],
  ["toBeNull", (s) => check(s, s.actual === null, "to be null")],
  ["toBeUndefined", (s) => check(s, s.actual === undefined, "to be undefined")],
  ["toBeDefined", (s) => check(s, s.actual !== undefined, "to be defined")],
  ["toBeNaN", (s) => check(s, Number.isNaN(s.actual), "to be NaN")],
  ["toBeTruthy", (s) => check(s, Boolean(s.actual), "to be truthy")],
  ["toBeFalsy", (s) => check(s, !s.actual, "to be falsy")],
  ["toBeTrue", (s) => check(s, s.actual === true, "to be true")],
  ["toBeFalse", (s) => check(s, s.actual === false, "to be false")],
  // SAFETY: > compares any two JavaScript values; the matcher compares what the test handed it, as Bun's does.
  ["toBeGreaterThan", (s, n) => check(s, (s.actual as number) > n, `> ${n}`)],
  // SAFETY: >= compares any two JavaScript values; the matcher compares what the test handed it, as Bun's does.
  ["toBeGreaterThanOrEqual", (s, n) => check(s, (s.actual as number) >= n, `>= ${n}`)],
  // SAFETY: < compares any two JavaScript values; the matcher compares what the test handed it, as Bun's does.
  ["toBeLessThan", (s, n) => check(s, (s.actual as number) < n, `< ${n}`)],
  // SAFETY: <= compares any two JavaScript values; the matcher compares what the test handed it, as Bun's does.
  ["toBeLessThanOrEqual", (s, n) => check(s, (s.actual as number) <= n, `<= ${n}`)],
  // SAFETY: subtraction converts any JavaScript value to a number; the matcher measures what the test handed it, as Bun's does.
  ["toBeCloseTo", (s, n, digits = 2) => check(s, Math.abs((s.actual as number) - n) < 10 ** -digits / 2, `close to ${n}`)],
  ["toBeInstanceOf", (s, type) => check(s, s.actual instanceof type, `instance of ${type?.name}`)],
  ["toBeTypeOf", (s, type) => check(s, kindOf(s.actual) === type, `of type ${type}`)],
  ["toBeOneOf", (s, list: unknown[]) => check(s, list.some((v) => equals(s.actual, v, false)), "to be one of")],
  ["toBeArray", (s) => check(s, Array.isArray(s.actual), "to be an array")],
  ["toBeString", (s) => check(s, isString(s.actual), "to be a string")],
  ["toBeNumber", (s) => check(s, isNumber(s.actual), "to be a number")],
  ["toBeFunction", (s) => check(s, isFunction(s.actual), "to be a function")],
  ["toBeEmpty", (s) => check(s, isEmpty(s.actual), "to be empty")],
  ["toHaveLength", (s, n) => check(s, lengthOf(s.actual) === n, `to have length ${n}`)],
  ["toHaveProperty", (s, path: string | string[], ...rest: unknown[]) => check(s, hasProperty(s.actual, path, rest), `to have property ${String(path)}`)],
  // SAFETY: spreading a value that is not iterable throws the TypeError the matcher reports, as Bun's does.
  ["toContain", (s, item) => check(s, isString(s.actual) ? s.actual.includes(item) : [...(s.actual as Iterable<unknown>)].some((v) => v === item), `to contain ${serialize(item)}`)],
  // SAFETY: spreading a value that is not iterable throws the TypeError the matcher reports, as Bun's does.
  ["toContainEqual", (s, item) => check(s, [...(s.actual as Iterable<unknown>)].some((v) => equals(v, item, false)), `to contain equal ${serialize(item)}`)],
  ["toContainKey", (s, key) => check(s, isObject(s.actual) && Object.prototype.hasOwnProperty.call(s.actual, key), `to contain key ${key}`)],
  ["toContainKeys", (s, keys: string[]) => check(s, isObject(s.actual) && keys.every((k) => Object.prototype.hasOwnProperty.call(s.actual, k)), "to contain keys")],
  ["toInclude", (s, text) => check(s, isString(s.actual) && s.actual.includes(text), `to include ${text}`)],
  ["toStartWith", (s, text) => check(s, isString(s.actual) && s.actual.startsWith(text), `to start with ${text}`)],
  ["toEndWith", (s, text) => check(s, isString(s.actual) && s.actual.endsWith(text), `to end with ${text}`)],
  ["toMatch", (s, pattern) => check(s, isString(s.actual) && (isString(pattern) ? s.actual.includes(pattern) : s.actual.search(pattern) !== -1), `to match ${String(pattern)}`)],
  ["toThrow", (s, expected) => {
    if (s.mode === "rejects") {
      check(s, throwMatches(s.actual, expected), `to reject matching ${String(expected)}`);
      return;
    }
    let threw = false;
    let error: unknown;
    try {
      // SAFETY: calling a value that is not a function throws the TypeError the matcher records, as Bun's does.
      (s.actual as Fn)();
    } catch (caught) {
      threw = true;
      error = caught;
    }
    record("threw", threw ? describeError(error) : "<nothing>");
    check(s, threw && throwMatches(error, expected), `to throw ${expected === undefined ? "" : String(expected)}`);
  }],
  ["toHaveBeenCalled", (s) => check(s, callsOf(s.actual).calls.length > 0, "to have been called")],
  ["toHaveBeenCalledOnce", (s) => check(s, callsOf(s.actual).calls.length === 1, "to have been called once")],
  ["toHaveBeenCalledTimes", (s, n) => check(s, callsOf(s.actual).calls.length === n, `to have been called ${n} times`)],
  ["toHaveBeenCalledWith", (s, ...args) => check(s, callsOf(s.actual).calls.some((c) => equals(c, args, false)), `to have been called with ${serialize(args)}`)],
  ["toHaveBeenLastCalledWith", (s, ...args) => { const c = callsOf(s.actual).calls; check(s, c.length > 0 && equals(c[c.length - 1], args, false), "last called with"); }],
  ["toHaveBeenNthCalledWith", (s, n, ...args) => { const c = callsOf(s.actual).calls; check(s, c.length >= n && equals(c[n - 1], args, false), `call ${n} with`); }],
  ["toHaveReturned", (s) => check(s, callsOf(s.actual).results.some((r) => r.type === "return"), "to have returned")],
  ["toHaveReturnedWith", (s, value) => check(s, callsOf(s.actual).results.some((r) => r.type === "return" && equals(r.value, value, false)), "to have returned with")],
  ["toHaveReturnedTimes", (s, n) => check(s, callsOf(s.actual).results.filter((r) => r.type === "return").length === n, "returned times")],
  ["toMatchSnapshot", () => { throw new Unsupported("toMatchSnapshot"); }],
  ["toMatchInlineSnapshot", () => { throw new Unsupported("toMatchInlineSnapshot"); }],
]);
for (const [alias, name] of [["toThrowError", "toThrow"], ["toBeCalled", "toHaveBeenCalled"], ["toBeCalledTimes", "toHaveBeenCalledTimes"], ["toBeCalledWith", "toHaveBeenCalledWith"], ["lastCalledWith", "toHaveBeenLastCalledWith"]]) {
  MATCHERS.set(alias, MATCHERS.get(name)!);
}

class Expectation<T> implements Subject {
  constructor(readonly actual: T, readonly negate: boolean, readonly mode: Mode) {}
  get not(): Expectation<T> { return new Expectation(this.actual, !this.negate, this.mode); }
  get resolves(): Settlement<T> { return new Settlement(this.actual, "resolves", this.negate); }
  get rejects(): Settlement<T> { return new Settlement(this.actual, "rejects", this.negate); }
}

class Settlement<S> {
  constructor(readonly source: S, readonly mode: "resolves" | "rejects", readonly negate: boolean) {}
  get not(): Settlement<S> { return new Settlement(this.source, this.mode, !this.negate); }
}

for (const [name, matcher] of MATCHERS) {
  Object.defineProperty(Expectation.prototype, name, {
    value<T>(this: Expectation<T>, ...args: unknown[]) { return matcher(this, ...args); },
  });
  Object.defineProperty(Settlement.prototype, name, {
    async value<S>(this: Settlement<S>, ...args: unknown[]) {
      const source = isFunction(this.source) ? this.source() : this.source;
      const result = await Promise.resolve(source).then(
        (value) => ({ ok: true, value }),
        (error) => ({ ok: false, value: error }),
      );
      record(this.mode === "resolves" ? "resolved" : "rejected", result.ok ? result.value : describeError(result.value));
      if (result.ok !== (this.mode === "resolves")) throw new AssertionError(`expected the promise to ${this.mode === "resolves" ? "resolve" : "reject"}, it ${result.ok ? "resolved" : "rejected"} with ${serialize(result.value)}`);
      return matcher({ actual: result.value, negate: this.negate, mode: this.mode }, ...args);
    },
  });
}

type Matchers = Record<string, Fn>;

function expectImpl<T>(actual: T): Expectation<T> & Matchers {
  record("expect", actual);
  // SAFETY: the loop above defines every name in MATCHERS on Expectation.prototype.
  return new Expectation(actual, false, "none") as Expectation<T> & Matchers;
}

export const expect = Object.assign(expectImpl, {
  any: (type: Fn) => new Any(type),
  anything: () => new Anything(),
  objectContaining: <S extends object>(sample: S) => new ObjectContaining(sample),
  arrayContaining: (sample: unknown[]) => new ArrayContaining(sample),
  stringContaining: (sample: string) => new StringContaining(sample),
  stringMatching: (pattern: RegExp | string) => new StringMatching(pattern),
  closeTo: (n: number, digits?: number) => new CloseTo(n, digits),
  not: {
    objectContaining: <S extends object>(sample: S) => new ObjectContaining(sample, true),
    arrayContaining: (sample: unknown[]) => new ArrayContaining(sample, true),
    stringContaining: (sample: string) => new StringContaining(sample, true),
    stringMatching: (pattern: RegExp | string) => new StringMatching(pattern, true),
  },
  assertions(): void {},
  hasAssertions(): void {},
  unreachable(message?: string): never { throw new AssertionError(message ?? "reached unreachable code"); },
  extend(): never { throw new Unsupported("expect.extend"); },
});
