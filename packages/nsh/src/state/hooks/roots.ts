import { actScope, commit, enterAct, Fiber, flushPassive, inAct, leaveAct, reconcile, render, unmount, type HostAdapter, type HostNode, type Node, type Pass } from "./fiber";

type Root = { fiber: Fiber; container: HostNode | null; element: Node; mounted: boolean };

const roots = new Set<Root>();
const dirty = new Set<Root>();
let flushScheduled = false;
let worked = 0;

declare global {
  var setImmediate: ((run: () => void) => void) | undefined;
}

const realImmediate = globalThis.setImmediate;
const realTimeout = globalThis.setTimeout;
const macrotask = () =>
  new Promise<void>((resolve) => {
    if (realImmediate) realImmediate(resolve);
    else realTimeout(resolve, 0);
  });

const emptyPass = (): Pass => ({ rendered: [], removed: [], toggled: [] });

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
  const pass = emptyPass();
  if (!root.mounted || root.fiber.dirty) {
    root.mounted = true;
    root.fiber.dirty = false;
    reconcile(root.fiber, root.element, pass);
  } else {
    const fibers: Fiber[] = [];
    topDirty(root.fiber, fibers);
    for (const fiber of fibers) render(fiber, pass);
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

export function createHookRoot(container: HostNode | null, host: HostAdapter | null) {
  const fiber = new Fiber("root", null, null, {}, null, host);
  const root: Root = { fiber, container, element: null, mounted: false };
  fiber.node = container;
  fiber.request = () => {
    dirty.add(root);
    requestFlush();
  };
  roots.add(root);
  return {
    render(element: Node) {
      root.element = element;
      fiber.dirty = true;
      dirty.add(root);
      requestFlush();
    },
    unmount() {
      const pass = emptyPass();
      for (const child of fiber.children) unmount(child, pass);
      fiber.children = [];
      commit(fiber, container, pass);
      roots.delete(root);
      dirty.delete(root);
      flushPassive();
    },
  };
}

async function settle() {
  flushWork();
  for (let round = 0; round < 1000; round++) {
    const before = worked;
    await macrotask();
    flushWork();
    if (worked === before) return;
  }
}

export function act<T>(callback: () => T | PromiseLike<T>): PromiseLike<T> {
  enterAct();
  let result: T | PromiseLike<T>;
  try {
    result = callback();
  } catch (cause) {
    leaveAct();
    if (!inAct()) flushWork();
    throw cause;
  }
  if (result instanceof Promise || (result instanceof Object && "then" in result && result.then instanceof Function)) {
    return Promise.resolve(result).then(
      async (value) => {
        leaveAct();
        if (!inAct()) await settle();
        return value;
      },
      (cause) => {
        leaveAct();
        throw cause;
      },
    );
  }
  leaveAct();
  if (!inAct()) flushWork();
  return Promise.resolve(result);
}

let syncDepth = 0;

export const inFlushSync = (): boolean => syncDepth > 0;

export function flushSync<T>(run: () => T): T {
  syncDepth++;
  try {
    const value = actScope(run);
    flushWork();
    return value;
  } finally {
    syncDepth--;
  }
}
