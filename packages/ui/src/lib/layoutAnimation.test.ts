import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';

const attributes = new Set<string>();
const frames: FrameRequestCallback[] = [];
const descriptors = new Map<string, PropertyDescriptor | undefined>();

type RootStub = { documentElement: { setAttribute: (name: string) => void; removeAttribute: (name: string) => void } };
type GlobalStub = typeof globalThis | RootStub | ((callback: FrameRequestCallback) => number) | (() => void) | (() => { matches: boolean });

let reducedMotion = false;

const setGlobal = (name: string, value: GlobalStub) => {
  descriptors.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
};

const runFrame = () => {
  const due = frames.splice(0);
  for (const frame of due) frame(0);
};

beforeEach(() => {
  jest.useFakeTimers();
  attributes.clear();
  frames.length = 0;
  setGlobal('window', globalThis);
  setGlobal('document', {
    documentElement: {
      setAttribute: (name: string) => attributes.add(name),
      removeAttribute: (name: string) => attributes.delete(name),
    },
  });
  setGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
  reducedMotion = false;
  setGlobal('matchMedia', () => ({ matches: reducedMotion }));
  setGlobal('cancelAnimationFrame', () => { frames.length = 0; });
});

afterEach(() => {
  jest.useRealTimers();
  for (const [name, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  descriptors.clear();
});

const { beginLayoutAnimation, cancelWhenLayoutSettled, holdLayoutAnimation, isLayoutAnimating, onLayoutAnimationStart, onWidthDragStart, runWhenLayoutSettled } = await import('./layoutAnimation');

describe('layoutAnimation', () => {
  test('runs a task at once when nothing animates', () => {
    let runs = 0;
    runWhenLayoutSettled(() => { runs += 1; });
    expect(runs).toBe(1);
    expect(isLayoutAnimating()).toBe(false);
  });

  test('holds tasks until one frame after the duration, then runs each once', () => {
    let pins = 0;
    const pin = () => { pins += 1; };
    beginLayoutAnimation(5);
    expect(isLayoutAnimating()).toBe(true);
    expect(attributes.has('data-panel-animating')).toBe(true);

    // The same task queued on every frame of the animation runs once.
    runWhenLayoutSettled(pin);
    runWhenLayoutSettled(pin);
    runWhenLayoutSettled(pin);
    runFrame();
    jest.advanceTimersByTime(10);
    expect(pins).toBe(0);
    expect(isLayoutAnimating()).toBe(true);

    runFrame();
    expect(pins).toBe(1);
    expect(isLayoutAnimating()).toBe(false);
    expect(attributes.has('data-panel-animating')).toBe(false);
  });

  test('the duration counts from the next frame, when the transition starts', () => {
    let runs = 0;
    beginLayoutAnimation(5);
    runWhenLayoutSettled(() => { runs += 1; });
    // A slow toggle frame: the duration has passed, the transition has not run.
    jest.advanceTimersByTime(10);
    runFrame();
    expect(runs).toBe(0);
    jest.advanceTimersByTime(10);
    runFrame();
    expect(runs).toBe(1);
  });

  test('a second animation extends the first instead of settling in between', () => {
    let runs = 0;
    beginLayoutAnimation(5);
    runWhenLayoutSettled(() => { runs += 1; });
    runFrame();
    jest.advanceTimersByTime(3);
    beginLayoutAnimation(15);
    runFrame();
    jest.advanceTimersByTime(8);
    runFrame();
    expect(runs).toBe(0);
    jest.advanceTimersByTime(12);
    runFrame();
    expect(runs).toBe(1);
  });

  test('with reduced motion the animation ends a frame after it starts', () => {
    reducedMotion = true;
    let runs = 0;
    beginLayoutAnimation(500);
    runWhenLayoutSettled(() => { runs += 1; });
    runFrame();
    jest.advanceTimersByTime(2);
    runFrame();
    expect(runs).toBe(1);
  });

  test('start listeners hear an animation start once, not its extension', () => {
    let starts = 0;
    const release = onLayoutAnimationStart(() => { starts += 1; });
    beginLayoutAnimation(2);
    beginLayoutAnimation(2);
    expect(starts).toBe(1);
    runFrame();
    jest.advanceTimersByTime(5);
    runFrame();
    beginLayoutAnimation(2);
    expect(starts).toBe(2);
    release();
    runFrame();
    jest.advanceTimersByTime(5);
    runFrame();
  });

  test('a drag holds tasks until a frame after its release, through any animation inside it', () => {
    let runs = 0;
    let starts = 0;
    const stop = onLayoutAnimationStart(() => { starts += 1; });
    const release = holdLayoutAnimation();
    expect(starts).toBe(1);
    runWhenLayoutSettled(() => { runs += 1; });
    // An animation that starts and ends during the drag does not settle it.
    beginLayoutAnimation(1);
    runFrame();
    jest.advanceTimersByTime(5);
    runFrame();
    expect(runs).toBe(0);
    expect(isLayoutAnimating()).toBe(true);

    release();
    release();
    expect(runs).toBe(0);
    runFrame();
    expect(runs).toBe(1);
    expect(isLayoutAnimating()).toBe(false);
    expect(attributes.has('data-panel-animating')).toBe(false);
    stop();
  });

  test('a width drag is announced also inside a running animation, a height drag never', () => {
    let drags = 0;
    const stop = onWidthDragStart(() => { drags += 1; });
    beginLayoutAnimation(1);
    const width = holdLayoutAnimation();
    expect(drags).toBe(1);
    const height = holdLayoutAnimation('height');
    expect(drags).toBe(1);
    width();
    height();
    const again = holdLayoutAnimation();
    expect(drags).toBe(2);
    again();
    stop();
    runFrame();
    jest.advanceTimersByTime(5);
    runFrame();
    expect(isLayoutAnimating()).toBe(false);
  });

  test('a cancelled task does not run', () => {
    let runs = 0;
    const task = () => { runs += 1; };
    beginLayoutAnimation(1);
    runWhenLayoutSettled(task);
    cancelWhenLayoutSettled(task);
    runFrame();
    jest.advanceTimersByTime(5);
    runFrame();
    expect(runs).toBe(0);
  });
});
