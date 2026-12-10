import { afterAll, afterEach, beforeAll, beforeEach, describe, expect as nshExpect, test } from "nsh/test";

type Args = readonly never[];
interface CallThis {
  readonly constructor?: { readonly name: string };
}
type Receiver = CallThis | undefined;
type Implementation<A extends Args, R> = (this: Receiver, ...args: A) => R;
type Result<R> = { type: "return"; value: R } | { type: "throw"; value: Error };

type MockState<A extends Args, R> = {
  calls: A[];
  results: Array<Result<R>>;
  instances: Receiver[];
  lastCall: A | undefined;
};

export type Mock<A extends Args = Args, R = void> = ((this: Receiver, ...args: A) => R) & {
  mock: MockState<A, R>;
  mockImplementation(next: Implementation<A, R>): Mock<A, R>;
  mockImplementationOnce(next: Implementation<A, R>): Mock<A, R>;
  mockReturnValue(value: R): Mock<A, R>;
  mockReturnValueOnce(value: R): Mock<A, R>;
  mockResolvedValue(value: Awaited<R>): Mock<A, R>;
  mockResolvedValueOnce(value: Awaited<R>): Mock<A, R>;
  mockRejectedValue(reason: Error): Mock<A, R>;
  mockRejectedValueOnce(reason: Error): Mock<A, R>;
  mockReturnThis(): Mock<A, R>;
  mockClear(): Mock<A, R>;
  mockReset(): Mock<A, R>;
  mockRestore(): void;
  getMockName(): string;
  mockName(name: string): Mock<A, R>;
};

const mocks = new WeakSet<object>();
const restorers = new Set<() => void>();

function createMock<A extends Args, R>(implementation?: Implementation<A, R>, restore?: () => void): Mock<A, R> {
  let impl = implementation;
  const once: Array<Implementation<A, R>> = [];
  let name = "mock";
  const state: MockState<A, R> = { calls: [], results: [], instances: [], lastCall: undefined };
  const call = function (this: Receiver, ...args: A): R {
    state.calls.push(args);
    state.lastCall = args;
    state.instances.push(this);
    const current = once.shift() ?? impl;
    try {
      // SAFETY: a mock without an implementation returns undefined, as Bun's does; R is undefined for such mocks.
      const value = current ? current.call(this, ...args) : (undefined as R);
      state.results.push({ type: "return", value });
      return value;
    } catch (error) {
      state.results.push({ type: "throw", value: error instanceof Error ? error : new Error(String(error)) });
      throw error;
    }
  };
  const fn: Mock<A, R> = Object.assign(call, {
    mock: state,
    mockImplementation: (next: Implementation<A, R>) => ((impl = next), fn),
    mockImplementationOnce: (next: Implementation<A, R>) => (once.push(next), fn),
    mockReturnValue: (value: R) => fn.mockImplementation(() => value),
    mockReturnValueOnce: (value: R) => fn.mockImplementationOnce(() => value),
    // SAFETY: a mock of an async function returns the promise of its value; R is that promise.
    mockResolvedValue: (value: Awaited<R>) => fn.mockImplementation(() => Promise.resolve(value) as R),
    // SAFETY: as above.
    mockResolvedValueOnce: (value: Awaited<R>) => fn.mockImplementationOnce(() => Promise.resolve(value) as R),
    // SAFETY: as above, for a rejected promise.
    mockRejectedValue: (reason: Error) => fn.mockImplementation(() => Promise.reject(reason) as R),
    // SAFETY: as above.
    mockRejectedValueOnce: (reason: Error) => fn.mockImplementationOnce(() => Promise.reject(reason) as R),
    mockReturnThis: () =>
      fn.mockImplementation(function (this: Receiver) {
        // SAFETY: mockReturnThis is for methods that return their receiver.
        return this as R;
      }),
    mockClear: () => {
      state.calls.length = 0;
      state.results.length = 0;
      state.instances.length = 0;
      state.lastCall = undefined;
      return fn;
    },
    mockReset: () => {
      fn.mockClear();
      once.length = 0;
      impl = undefined;
      return fn;
    },
    mockRestore: () => {
      fn.mockReset();
      if (!restore) return;
      restore();
      restorers.delete(restore);
    },
    getMockName: () => name,
    mockName: (next: string) => ((name = next), fn),
  });
  mocks.add(fn);
  return fn;
}

export const mock = Object.assign(<A extends Args, R>(implementation?: Implementation<A, R>) => createMock(implementation), {
  restore() {
    for (const restore of [...restorers]) restore();
    restorers.clear();
  },
  module(): never {
    throw new Error("mock.module is not available in NSH: a test that replaces modules stays on Bun");
  },
});

type SpyArgs<O, K extends keyof O> = O[K] extends (...args: infer A) => infer _R ? A & Args : Args;
type SpyResult<O, K extends keyof O> = O[K] extends (...args: infer _A) => infer R ? R : void;

export function spyOn<O extends object, K extends keyof O>(owner: O, key: K): Mock<SpyArgs<O, K>, SpyResult<O, K>> {
  const original = owner[key];
  if (isMock(original)) {
    // SAFETY: a value createMock made is a Mock; spying on a spied method returns the spy already there, as Bun does.
    return original as Mock<SpyArgs<O, K>, SpyResult<O, K>>;
  }
  const hadOwn = Object.prototype.hasOwnProperty.call(owner, key);
  const restore = () => {
    if (hadOwn) owner[key] = original;
    else delete owner[key];
  };
  // SAFETY: spyOn is called on a method, so the original value is a function with the method's parameters and result.
  const method = original as Implementation<SpyArgs<O, K>, SpyResult<O, K>>;
  const spy = createMock<SpyArgs<O, K>, SpyResult<O, K>>(function (this: Receiver, ...args) {
    return method.call(this, ...args);
  }, restore);
  // SAFETY: the spy has the method's parameters and result, which is what the property holds.
  owner[key] = spy as O[K];
  restorers.add(restore);
  return spy;
}

function isMock<V>(value: V): boolean {
  return value instanceof Function && mocks.has(value);
}

function equals<A, B>(a: A, b: B): boolean {
  try {
    nshExpect(a).toEqual(b);
    return true;
  } catch {
    return false;
  }
}

function describeValue<V>(value: V): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function strictEquals<A, B>(a: A, b: B): boolean {
  if (Object.is(a, b)) return true;
  if (!(a instanceof Object) || !(b instanceof Object)) return false;
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let index = 0; index < a.length; index += 1) {
      if (index in a !== index in b || !strictEquals(a[index], b[index])) return false;
    }
    return true;
  }
  if (a instanceof Map || a instanceof Set || a instanceof Date || a instanceof RegExp || ArrayBuffer.isView(a)) return equals(a, b);
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((key) => Object.prototype.hasOwnProperty.call(b, key) && strictEquals(Object.getOwnPropertyDescriptor(a, key)?.value, Object.getOwnPropertyDescriptor(b, key)?.value));
}

function propertyAt<V>(value: V, path: string | ReadonlyArray<string | number>) {
  const parts = Array.isArray(path) ? path : String(path).replace(/\[(\w+)\]/g, ".$1").split(".").filter((part) => part.length > 0);
  let current: V | undefined = value;
  for (const part of parts) {
    if (current === null || current === undefined || !(part in Object(current))) return { found: false, value: undefined };
    current = Object.getOwnPropertyDescriptor(Object(current), part)?.value ?? Object(current)[part];
  }
  return { found: true, value: current };
}

type Check = { pass: boolean; message: string };
type MockLike = { mock: MockState<Args, void> };

function mockOf<V>(received: V): MockLike {
  if (!isMock(received)) throw new Error(`expected a mock or spy, received ${describeValue(received)}`);
  // SAFETY: isMock found the value among the mocks createMock made, each of which carries its mock state.
  return received as V & MockLike;
}

const isText = <V>(value: V) => Object(value) instanceof String;

const EXTRA = new Map<string, <V, E extends readonly never[]>(received: V, ...expected: E) => Check>();
const extra = (name: string, check: (received: never, ...expected: never[]) => Check) => {
  // SAFETY: each matcher reads its received and expected values as Bun's documents them; a mismatch fails the check instead of crashing it.
  EXTRA.set(name, check as <V, E extends readonly never[]>(received: V, ...expected: E) => Check);
};

extra("toBeInstanceOf", <V>(received: V, type: abstract new (...args: never[]) => object) => ({ pass: received instanceof type, message: `expected ${describeValue(received)} to be an instance of ${type.name}` }));
extra("toStrictEqual", <V, E>(received: V, expected: E) => ({ pass: strictEquals(received, expected), message: `expected ${describeValue(received)} to strictly equal ${describeValue(expected)}` }));
extra("toBeCloseTo", (received: number, expected: number, digits = 2) => ({ pass: Math.abs(received - expected) < 10 ** -digits / 2, message: `expected ${received} to be close to ${expected}` }));
extra("toHaveProperty", <V, E>(received: V, path: string, ...value: E[]) => {
  const at = propertyAt(received, path);
  const pass = at.found && (value.length === 0 || equals(at.value, value[0]));
  return { pass, message: `expected ${describeValue(received)} to have property ${path}${value.length ? ` equal to ${describeValue(value[0])}` : ""}` };
});
extra("toStartWith", (received: string, prefix: string) => ({ pass: isText(received) && received.startsWith(prefix), message: `expected ${describeValue(received)} to start with ${describeValue(prefix)}` }));
extra("toEndWith", (received: string, suffix: string) => ({ pass: isText(received) && received.endsWith(suffix), message: `expected ${describeValue(received)} to end with ${describeValue(suffix)}` }));
extra("toInclude", (received: string, part: string) => ({ pass: isText(received) && received.includes(part), message: `expected ${describeValue(received)} to include ${describeValue(part)}` }));
extra("toBeArray", <V>(received: V) => ({ pass: Array.isArray(received), message: `expected ${describeValue(received)} to be an array` }));
extra("toBeOneOf", <V, E>(received: V, options: E[]) => ({ pass: options.some((option) => equals(received, option)), message: `expected ${describeValue(received)} to be one of ${describeValue(options)}` }));
extra("toHaveBeenCalled", <V>(received: V) => ({ pass: mockOf(received).mock.calls.length > 0, message: "expected the mock to have been called" }));
extra("toHaveBeenCalledTimes", <V>(received: V, times: number) => {
  const count = mockOf(received).mock.calls.length;
  return { pass: count === times, message: `expected the mock to have been called ${times} times, it was called ${count} times` };
});
extra("toHaveBeenCalledWith", <V, E>(received: V, ...args: E[]) => {
  const calls = mockOf(received).mock.calls;
  return { pass: calls.some((call) => equals(call, args)), message: `expected the mock to have been called with ${describeValue(args)}, calls: ${describeValue(calls)}` };
});
extra("toHaveBeenLastCalledWith", <V, E>(received: V, ...args: E[]) => {
  const calls = mockOf(received).mock.calls;
  return { pass: calls.length > 0 && equals(calls[calls.length - 1], args), message: `expected the last call to be ${describeValue(args)}, calls: ${describeValue(calls)}` };
});
extra("toHaveBeenNthCalledWith", <V, E>(received: V, nth: number, ...args: E[]) => {
  const calls = mockOf(received).mock.calls;
  return { pass: equals(calls[nth - 1], args), message: `expected call ${nth} to be ${describeValue(args)}, calls: ${describeValue(calls)}` };
});
extra("toHaveReturned", <V>(received: V) => ({ pass: mockOf(received).mock.results.some((result) => result.type === "return"), message: "expected the mock to have returned" }));
for (const [alias, name] of [["toBeCalled", "toHaveBeenCalled"], ["toBeCalledTimes", "toHaveBeenCalledTimes"], ["toBeCalledWith", "toHaveBeenCalledWith"]] as const) {
  const check = EXTRA.get(name);
  if (check) EXTRA.set(alias, check);
}

type Matchers = { [name: string]: (...expected: never[]) => void | Promise<void> } & { not: Matchers; resolves: Matchers; rejects: Matchers };

function settle<V>(received: V | (() => V), mode: "resolves" | "rejects"): Promise<Awaited<V> | Error> {
  const promise = received instanceof Function ? received() : received;
  return Promise.resolve(promise).then(
    (value) => {
      if (mode === "rejects") throw new Error(`expected the promise to reject, it resolved to ${describeValue(value)}`);
      return value;
    },
    (error: Error) => {
      if (mode === "resolves") throw new Error(`expected the promise to resolve, it rejected with ${String(error)}`);
      return error;
    },
  );
}

function thrownBy<V>(received: V) {
  try {
    if (received instanceof Function) received();
    return { threw: false, error: undefined };
  } catch (error) {
    return { threw: true, error: error instanceof Error ? error : new Error(String(error)) };
  }
}

function matchers<V>(received: V, negated: boolean): Matchers {
  const base = () => (negated ? nshExpect(received).not : nshExpect(received));
  const handler: ProxyHandler<Matchers> = {
    get(_target, key) {
      if (key === "not") return matchers(received, !negated);
      if (key === "resolves" || key === "rejects") return asyncMatchers(received, key, negated);
      const name = String(key);
      const check = EXTRA.get(name);
      if (check) {
        return (...expected: never[]) => {
          const { pass, message } = check(received, ...expected);
          if (pass === negated) throw new Error(negated ? `not: ${message}` : message);
        };
      }
      if (name === "toThrow" || name === "toThrowError") {
        return <E>(expected?: E) => {
          if (expected === undefined || expected === null || expected instanceof RegExp || expected instanceof Function || expected instanceof Error || isText(expected)) {
            // SAFETY: nsh's toThrow takes a message, a pattern, an error class or an error, the kinds checked above.
            base().toThrow(expected as string | RegExp | (abstract new () => Error) | Error | null | undefined);
            return;
          }
          const { threw, error } = thrownBy(received);
          if ((threw && equals(error, expected)) === negated) throw new Error(`expected the function to throw ${describeValue(expected)}`);
        };
      }
      const expectation = base();
      const method = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(expectation), name)?.value;
      return method instanceof Function ? (...args: never[]) => method.apply(expectation, args) : undefined;
    },
  };
  return new Proxy<Matchers>(Object.create(null), handler);
}

function asyncMatchers<V>(received: V, mode: "resolves" | "rejects", negated: boolean): Matchers {
  const handler: ProxyHandler<Matchers> = {
    get(_target, key) {
      if (key === "not") return asyncMatchers(received, mode, !negated);
      if (key === "then") return undefined;
      const name = String(key);
      return async (...expected: never[]) => {
        const value = await settle(received, mode);
        const subject = mode === "rejects" && (name === "toThrow" || name === "toThrowError")
          ? () => {
              throw value;
            }
          : value;
        return matchers(subject, negated)[name](...expected);
      };
    },
  };
  return new Proxy<Matchers>(Object.create(null), handler);
}

export const expect = Object.assign(<V>(value: V) => matchers(value, false), {
  assertions() {},
  hasAssertions() {},
});

type FakeTimer = { id: number; at: number; run: () => void; every: number | null };
const realTimers = { setTimeout, clearTimeout, setInterval, clearInterval, Date };
let fake: { now: number; seq: number; timers: Map<number, FakeTimer> } | null = null;

function installFakes() {
  const state = { now: realTimers.Date.now(), seq: 1, timers: new Map<number, FakeTimer>() };
  fake = state;
  const schedule = (run: () => void, ms: number | undefined, every: boolean) => {
    const delay = Math.max(0, Number(ms) || 0);
    const id = state.seq++;
    state.timers.set(id, { id, at: state.now + delay, run, every: every ? Math.max(1, delay) : null });
    return id;
  };
  const RealDate = realTimers.Date;
  class FakeDate extends RealDate {
    constructor(...args: ConstructorParameters<DateConstructor> | []) {
      if (args.length === 0) super(state.now);
      else super(...args);
    }
    static now() {
      return state.now;
    }
  }
  Object.assign(globalThis, {
    setTimeout: <A extends Args>(fn: (...args: A) => void, ms?: number, ...args: A) => schedule(() => fn(...args), ms, false),
    setInterval: <A extends Args>(fn: (...args: A) => void, ms?: number, ...args: A) => schedule(() => fn(...args), ms, true),
    clearTimeout: (id: number) => void state.timers.delete(id),
    clearInterval: (id: number) => void state.timers.delete(id),
    Date: FakeDate,
  });
}

function nextDue(state: NonNullable<typeof fake>, end: number): FakeTimer | undefined {
  let next: FakeTimer | undefined;
  for (const timer of state.timers.values()) {
    if (timer.at <= end && (!next || timer.at < next.at || (timer.at === next.at && timer.id < next.id))) next = timer;
  }
  return next;
}

function advance(ms: number) {
  const state = fake;
  if (!state) throw new Error("jest.advanceTimersByTime needs jest.useFakeTimers()");
  const end = state.now + ms;
  for (let next = nextDue(state, end); next; next = nextDue(state, end)) {
    state.now = next.at;
    if (next.every === null) state.timers.delete(next.id);
    else next.at += next.every;
    next.run();
  }
  state.now = end;
}

const earliest = (state: NonNullable<typeof fake>) => Math.min(...[...state.timers.values()].map((timer) => timer.at));

export function setSystemTime(time?: Date | number) {
  if (fake) fake.now = time === undefined ? realTimers.Date.now() : Number(time);
}

export const jest = {
  fn: <A extends Args, R>(implementation?: Implementation<A, R>) => createMock(implementation),
  spyOn,
  restoreAllMocks: () => mock.restore(),
  clearAllMocks() {},
  useFakeTimers(options?: { now?: number | Date }) {
    if (!fake) installFakes();
    if (options?.now !== undefined) setSystemTime(options.now);
    return jest;
  },
  useRealTimers() {
    fake = null;
    Object.assign(globalThis, realTimers);
    return jest;
  },
  advanceTimersByTime(ms: number) {
    advance(ms);
    return jest;
  },
  advanceTimersToNextTimer() {
    if (fake && fake.timers.size > 0) advance(earliest(fake) - fake.now);
    return jest;
  },
  runAllTimers() {
    for (let round = 0; fake && fake.timers.size > 0 && round < 10_000; round += 1) advance(earliest(fake) - fake.now);
    return jest;
  },
  runOnlyPendingTimers() {
    if (fake && fake.timers.size > 0) advance(Math.max(...[...fake.timers.values()].map((timer) => timer.at)) - fake.now);
    return jest;
  },
  getTimerCount: () => fake?.timers.size ?? 0,
  clearAllTimers() {
    fake?.timers.clear();
  },
  now: () => (fake ? fake.now : realTimers.Date.now()),
  setSystemTime(time?: Date | number) {
    setSystemTime(time);
    return jest;
  },
  isFakeTimers: () => fake !== null,
};

export const vi = jest;

export { afterAll, afterEach, beforeAll, beforeEach, describe, test, test as it };
