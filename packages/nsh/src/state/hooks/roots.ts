import { actScope, commit, enterAct, Fiber, flushPassive, inAct, leaveAct, reconcile, render, unmount, type HostAdapter, type Pass } from "./fiber";

type Root = { fiber: Fiber; container: unknown; element: unknown; mounted: boolean };

const roots = new Set<Root>();
let worked = 0;
const realImmediate: ((run: () => void) => unknown) | undefined = (globalThis as { setImmediate?: (run: () => void) => unknown }).setImmediate;
const realTimeout = globalThis.setTimeout;
const macrotask = () => new Promise<void>((resolve) => (realImmediate ? realImmediate(resolve) : realTimeout(resolve, 0)));
const dirty = new Set<Root>();
let flushScheduled = false;

function requestFlush() {
  if (flushScheduled || inAct()) return;
  flushScheduled = true;
  queueMicrotask(() => {
    flushScheduled = false;
    flushWork();
  });
}

function topDirty(fiber: Fiber, into: Fiber[]) {
  if (!fiber.alive) return;
  if (fiber.dirty && (fiber.kind === "component" || fiber.kind === "class")) {
    into.push(fiber);
    return;
  }
  for (const child of fiber.children) topDirty(child, into);
}

function renderRoot(root: Root) {
  const pass: Pass = { rendered: [], removed: [], toggled: [] };
  if (!root.mounted) {
    root.mounted = true;
    root.fiber.dirty = false;
    reconcile(root.fiber, root.element, pass);
  } else {
    const fibers: Fiber[] = [];
    if (root.fiber.dirty) {
      root.fiber.dirty = false;
      reconcile(root.fiber, root.element, pass);
    } else {
      topDirty(root.fiber, fibers);
      for (const fiber of fibers) render(fiber, pass);
    }
  }
  commit(root.fiber, root.container, pass);
}

export function flushWork(): boolean {
  let didWork = false;
  for (let rounds = 0; rounds < 1000; rounds++) {
    const ranPassive = flushPassive();
    if (dirty.size === 0 && !ranPassive) return didWork;
    didWork = true;
    worked++;
    const pending = [...dirty];
    dirty.clear();
    for (const root of pending) if (roots.has(root)) renderRoot(root);
  }
  throw new Error("Maximum update depth exceeded.");
}

export function createHookRoot(container: unknown, host: HostAdapter | null) {
  const fiber = new Fiber("root", null, null, {}, null, host);
  const root: Root = { fiber, container, element: null, mounted: false };
  fiber.node = container;
  fiber.request = () => {
    dirty.add(root);
    requestFlush();
  };
  roots.add(root);
  return {
    render(element: unknown) {
      root.element = element;
      fiber.dirty = true;
      dirty.add(root);
      requestFlush();
    },
    unmount() {
      const pass: Pass = { rendered: [], removed: [], toggled: [] };
      for (const child of fiber.children) unmount(child, pass);
      fiber.children = [];
      commit(fiber, container, pass);
      roots.delete(root);
      dirty.delete(root);
      flushPassive();
    },
  };
}

type Thenable<T> = PromiseLike<T>;

const isThenable = (value: unknown): value is Thenable<unknown> =>
  typeof value === "object" && value !== null && typeof (value as { then?: unknown }).then === "function";

async function settle() {
  flushWork();
  for (let round = 0; round < 1000; round++) {
    const before = worked;
    await macrotask();
    flushWork();
    if (worked === before) return;
  }
}

export function act<T>(callback: () => T | Promise<T>): Thenable<T> {
  enterAct();
  let result: T | Promise<T>;
  try {
    result = callback();
  } catch (error) {
    leaveAct();
    if (!inAct()) flushWork();
    throw error;
  }
  if (isThenable(result)) {
    return Promise.resolve(result).then(
      async (value) => {
        leaveAct();
        if (!inAct()) await settle();
        return value;
      },
      (error) => {
        leaveAct();
        throw error;
      },
    );
  }
  leaveAct();
  if (!inAct()) flushWork();
  const value = result;
  return {
    then(onFulfilled, onRejected) {
      return Promise.resolve(value).then(onFulfilled, onRejected);
    },
  };
}

export function flushSync<T>(run: () => T): T {
  const value = actScope(run);
  flushWork();
  return value;
}
