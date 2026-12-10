import { Unsupported } from "./errors";
import { type Fn, type MockState, propertyOf, registerMockState } from "./kinds";

const spies: Array<() => void> = [];

export interface Mock extends Fn {
  mock: MockState;
  mockImplementation(fn: Fn): Mock;
  mockImplementationOnce(fn: Fn): Mock;
  mockReturnValue<T>(value: T): Mock;
  mockReturnValueOnce<T>(value: T): Mock;
  mockResolvedValue<T>(value: T): Mock;
  mockResolvedValueOnce<T>(value: T): Mock;
  mockRejectedValue<T>(value: T): Mock;
  mockRejectedValueOnce<T>(value: T): Mock;
  mockReturnThis(): Mock;
  mockClear(): Mock;
  mockReset(): Mock;
  mockRestore(): void;
  mockName(name: string): Mock;
  getMockName(): string;
  getMockImplementation(): Fn | undefined;
}

function createMock(initial?: Fn, restore?: () => void): Mock {
  let impl: Fn | undefined = initial;
  let once: Fn[] = [];
  let name = "mock";
  const state: MockState = { calls: [], results: [], instances: [] };
  registerMockState(state);
  const mock: Mock = Object.assign(function mock<This>(this: This, ...args: unknown[]) {
    state.calls.push(args);
    state.lastCall = args;
    state.instances.push(this);
    const run = once.length > 0 ? once.shift() : impl;
    try {
      const value = run ? (new.target ? Reflect.construct(run, args) : run.apply(this, args)) : undefined;
      state.results.push({ type: "return", value });
      return value;
    } catch (error) {
      state.results.push({ type: "throw", value: error });
      throw error;
    }
  }, {
    mock: state,
    mockImplementation: (fn: Fn) => { impl = fn; return mock; },
    mockImplementationOnce: (fn: Fn) => { once.push(fn); return mock; },
    mockReturnValue: <T>(value: T) => mock.mockImplementation(() => value),
    mockReturnValueOnce: <T>(value: T) => mock.mockImplementationOnce(() => value),
    mockResolvedValue: <T>(value: T) => mock.mockImplementation(() => Promise.resolve(value)),
    mockResolvedValueOnce: <T>(value: T) => mock.mockImplementationOnce(() => Promise.resolve(value)),
    mockRejectedValue: <T>(value: T) => mock.mockImplementation(() => Promise.reject(value)),
    mockRejectedValueOnce: <T>(value: T) => mock.mockImplementationOnce(() => Promise.reject(value)),
    mockReturnThis: () => mock.mockImplementation(function <This>(this: This) { return this; }),
    mockClear: () => { state.calls = []; state.results = []; state.instances = []; state.lastCall = undefined; return mock; },
    mockReset: () => { mock.mockClear(); impl = undefined; once = []; return mock; },
    mockRestore: () => { mock.mockReset(); restore?.(); },
    mockName: (n: string) => { name = n; return mock; },
    getMockName: () => name,
    getMockImplementation: () => impl,
  });
  return mock;
}

export function spyOn<T extends object>(target: T, key: string): Mock {
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  // SAFETY: spyOn wraps the method under key; a value that is not a function throws where the spy calls it, as Bun's spyOn does.
  const original = propertyOf(target, key) as Fn;
  const restore = () => {
    if (descriptor) {
      Object.defineProperty(target, key, descriptor);
      return;
    }
    // SAFETY: the spy defined key on target as a configurable property, which delete removes.
    delete (target as Record<string, Fn>)[key];
  };
  const spy = createMock(function <This>(this: This, ...args: unknown[]) { return original.apply(this, args); }, restore);
  Object.defineProperty(target, key, { configurable: true, writable: true, enumerable: descriptor?.enumerable ?? true, value: spy });
  spies.push(restore);
  return spy;
}

export const mock = Object.assign((impl?: Fn) => createMock(impl), {
  module(): never { throw new Unsupported("mock.module"); },
  restore() { while (spies.length > 0) spies.pop()!(); },
  clearAllMocks() {},
});

export const jest = {
  fn: (impl?: Fn) => createMock(impl),
  spyOn,
  restoreAllMocks: () => mock.restore(),
  clearAllMocks() {},
  useFakeTimers(): never { throw new Unsupported("jest.useFakeTimers"); },
  useRealTimers() {},
  advanceTimersByTime(): never { throw new Unsupported("jest.advanceTimersByTime"); },
  setSystemTime(): never { throw new Unsupported("jest.setSystemTime"); },
};
export const vi = jest;

export function setSystemTime(): never {
  throw new Unsupported("setSystemTime");
}
