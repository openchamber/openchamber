// happy-dom keeps its own references to the timer functions it finds while it
// loads, and `window.setTimeout` calls those. `jest.useFakeTimers()` replaces
// only the globals, so without this `window` timers would stay real in a test
// that fakes time. happy-dom gets functions that use the global while it is
// fake, which Bun marks with `setTimeout.clock` as Jest does, and the real one
// otherwise: some tests make the window's timers the globals, and following
// those would call back here forever.
const { setTimeout, clearTimeout, setInterval, clearInterval, setImmediate, clearImmediate } = globalThis;
const originals = { setTimeout, clearTimeout, setInterval, clearInterval, setImmediate, clearImmediate };

const following = <Args extends unknown[], Result>(original: (...args: Args) => Result, current: () => (...args: Args) => Result) => (
  (...args: Args): Result => (Object.hasOwn(globalThis.setTimeout, 'clock') ? current() : original)(...args)
);

Object.assign(globalThis, {
  setTimeout: following(setTimeout, () => globalThis.setTimeout),
  clearTimeout: following(clearTimeout, () => globalThis.clearTimeout),
  setInterval: following(setInterval, () => globalThis.setInterval),
  clearInterval: following(clearInterval, () => globalThis.clearInterval),
  setImmediate: following(setImmediate, () => globalThis.setImmediate),
  clearImmediate: following(clearImmediate, () => globalThis.clearImmediate),
});
try {
  await import('happy-dom');
} finally {
  Object.assign(globalThis, originals);
}

export {};
