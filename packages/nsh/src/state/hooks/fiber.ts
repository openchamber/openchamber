export const ELEMENT = Symbol.for("react.transitional.element");
export const FRAGMENT = Symbol.for("react.fragment");
export const CONTEXT = Symbol.for("react.context");
export const CONSUMER = Symbol.for("react.consumer");
export const FORWARD_REF = Symbol.for("react.forward_ref");
export const MEMO = Symbol.for("react.memo");
export const LAZY = Symbol.for("react.lazy");
export const PORTAL = Symbol.for("react.portal");
export const PORTAL_TYPE = { $$typeof: PORTAL };
export const ACTIVITY = Symbol.for("react.activity");
export const PROFILER = Symbol.for("react.profiler");

export type ClassInstance = {
  props: Props;
  state: unknown;
  context?: unknown;
  render(): unknown;
  componentDidMount?(): void;
  componentDidUpdate?(previousProps: Props, previousState: unknown, snapshot?: unknown): void;
  getSnapshotBeforeUpdate?(previousProps: Props, previousState: unknown): unknown;
  componentWillUnmount?(): void;
  componentDidCatch?(error: unknown, info: { componentStack: string }): void;
  updater?: { enqueue(partial: unknown, callback?: () => void): void; force(): void };
};

type ClassType = (new (props: Props) => ClassInstance) & {
  getDerivedStateFromError?(error: unknown): unknown;
  getDerivedStateFromProps?(props: Props, state: unknown): unknown;
  prototype: { isReactComponent?: unknown };
};

export type Props = Record<string, unknown> & { children?: unknown };

export type Element = {
  $$typeof: symbol;
  type: unknown;
  key: string | null;
  ref: unknown;
  props: Props;
};

export type Context<T> = {
  $$typeof: symbol;
  defaultValue: T;
  Provider: Context<T>;
  Consumer: { $$typeof: symbol; _context: Context<T> };
  displayName?: string;
};

export type Component = (props: Props, ref?: unknown) => unknown;

type Deps = readonly unknown[] | undefined | null;

type Update = { action: unknown; hasEager: boolean; eager: unknown };

type StateSlot = { kind: "state"; state: unknown; queue: Update[]; reducer: (state: unknown, action: unknown) => unknown; dispatch: (action: unknown) => void };
type EffectSlot = {
  kind: "effect";
  phase: "insertion" | "layout" | "passive";
  create: () => unknown;
  destroy: (() => void) | undefined;
  deps: Deps;
  pending: boolean;
};
type MemoSlot = { kind: "memo"; deps: Deps; value: unknown };
type RefSlot = { kind: "ref"; ref: { current: unknown } };
type ExternalSlot = {
  kind: "external";
  value: unknown;
  getSnapshot: () => unknown;
  subscribe: (notify: () => void) => () => void;
  unsubscribe: (() => void) | undefined;
  subscribed: ((notify: () => void) => () => void) | undefined;
};
type IdSlot = { kind: "id"; id: string };
type DeferredSlot = { kind: "deferred"; value: unknown; advance: boolean };
type EventSlot = { kind: "event"; latest: (...args: unknown[]) => unknown; call: (...args: unknown[]) => unknown };
type Slot = StateSlot | EffectSlot | MemoSlot | RefSlot | ExternalSlot | IdSlot | EventSlot | DeferredSlot;

export type HostAdapter = {
  createNode(type: string, fiber: Fiber): unknown;
  createText(text: string): unknown;
  setText(node: unknown, text: string): void;
  setProps(node: unknown, type: string, next: Props, previous: Props | null): void;
  place(parent: unknown, children: unknown[]): void;
  remove(node: unknown): void;
};

export type FiberKind = "root" | "component" | "class" | "host" | "text" | "fragment" | "provider" | "consumer" | "portal" | "activity" | "profiler";

export class Fiber {
  kind: FiberKind;
  type: unknown;
  key: string | null;
  props: Props;
  ref: unknown = null;
  parent: Fiber | null;
  children: Fiber[] = [];
  slots: Slot[] = [];
  index = 0;
  node: unknown = null;
  alive = true;
  dirty = false;
  renderPhaseUpdate = false;
  host: HostAdapter | null;
  request: ((fiber: Fiber) => void) | null = null;
  output: unknown = undefined;
  contexts: Map<Context<unknown>, () => unknown> | null = null;
  committedProps: Props | null = null;
  instance: ClassInstance | null = null;
  classQueue: Array<{ partial: unknown; callback?: () => void }> = [];
  mounted = false;
  previous: { props: Props; state: unknown } | null = null;
  snapshot: unknown = undefined;
  caught: unknown[] = [];
  forceUpdate = false;
  classCallbacks: Array<() => void> = [];
  deferAfterCommit = false;
  attachedRef: unknown = null;
  refCleanup: (() => void) | null = null;
  hidden = false;

  constructor(kind: FiberKind, type: unknown, key: string | null, props: Props, parent: Fiber | null, host: HostAdapter | null) {
    this.kind = kind;
    this.type = type;
    this.key = key;
    this.props = props;
    this.parent = parent;
    this.host = host;
  }

  rootOf(): Fiber {
    let fiber: Fiber = this;
    while (fiber.parent) fiber = fiber.parent;
    return fiber;
  }
}

let current: Fiber | null = null;
let idCounter = 0;

export function currentFiber(): Fiber | null {
  return current;
}

function nextSlot<S extends Slot>(make: () => S): S {
  const fiber = current;
  if (!fiber) throw new Error("A React hook was called outside a component or useHook: call it inside a reactive function hosted by useHook (packages/nsh/DOCUMENTATION.md, Hooks)");
  const at = fiber.index++;
  let slot = fiber.slots[at];
  if (!slot) {
    slot = make();
    fiber.slots[at] = slot;
  }
  return slot as S;
}

const depsChanged = (previous: Deps, next: Deps) =>
  !previous || !next || previous.length !== next.length || next.some((value, at) => !Object.is(value, previous[at]));

function schedule(fiber: Fiber) {
  if (!fiber.alive) return;
  fiber.dirty = true;
  const root = fiber.rootOf();
  root.request?.(fiber);
}

const basicReducer = (state: unknown, action: unknown) => (typeof action === "function" ? (action as (value: unknown) => unknown)(state) : action);

export function useReducerSlot(reducer: (state: unknown, action: unknown) => unknown, initial: () => unknown): [unknown, (action: unknown) => void] {
  const fiber = current as Fiber;
  const slot = nextSlot<StateSlot>(() => {
    const made: StateSlot = { kind: "state", state: initial(), queue: [], reducer, dispatch: () => undefined };
    made.dispatch = (action) => {
      if (!fiber.alive) return;
      if (current === fiber) {
        made.queue.push({ action, hasEager: false, eager: undefined });
        fiber.renderPhaseUpdate = true;
        return;
      }
      if (made.queue.length === 0 && !fiber.dirty) {
        const eager = made.reducer(made.state, action);
        if (Object.is(eager, made.state)) return;
        made.queue.push({ action, hasEager: true, eager });
      } else {
        made.queue.push({ action, hasEager: false, eager: undefined });
      }
      schedule(fiber);
    };
    return made;
  });
  slot.reducer = reducer;
  if (slot.queue.length > 0) {
    let state = slot.state;
    for (const update of slot.queue) state = update.hasEager ? update.eager : reducer(state, update.action);
    slot.queue = [];
    slot.state = state;
  }
  return [slot.state, slot.dispatch];
}

export function useStateSlot(initial: unknown): [unknown, (action: unknown) => void] {
  return useReducerSlot(basicReducer, () => (typeof initial === "function" ? (initial as () => unknown)() : initial));
}

export function useEffectSlot(phase: EffectSlot["phase"], create: () => unknown, deps: Deps) {
  const slot = nextSlot<EffectSlot>(() => ({ kind: "effect", phase, create, destroy: undefined, deps: undefined, pending: true }));
  if (slot.pending || depsChanged(slot.deps, deps)) {
    slot.create = create;
    slot.deps = deps;
    slot.pending = true;
  }
}

export function useMemoSlot<T>(factory: () => T, deps: Deps): T {
  const slot = nextSlot<MemoSlot>(() => ({ kind: "memo", deps: undefined, value: undefined }));
  if (slot.deps === undefined || depsChanged(slot.deps, deps)) {
    slot.value = factory();
    slot.deps = deps ?? null;
  }
  return slot.value as T;
}

export function useRefSlot<T>(initial: T): { current: T } {
  return nextSlot<RefSlot>(() => ({ kind: "ref", ref: { current: initial } })).ref as { current: T };
}

export function useIdSlot(): string {
  return nextSlot<IdSlot>(() => ({ kind: "id", id: `«r${(idCounter++).toString(36)}»` })).id;
}

export function useDeferredSlot<T>(value: T, initial?: T): T {
  const fiber = current as Fiber;
  const slot = nextSlot<DeferredSlot>(() => ({ kind: "deferred", value: initial === undefined ? value : initial, advance: initial !== undefined }));
  if (slot.advance) {
    slot.advance = false;
    slot.value = value;
    return value;
  }
  if (!Object.is(slot.value, value)) {
    slot.advance = true;
    fiber.deferAfterCommit = true;
  }
  return slot.value as T;
}

export function useEventSlot<A extends unknown[], R>(handler: (...args: A) => R): (...args: A) => R {
  const slot = nextSlot<EventSlot>(() => {
    const made: EventSlot = { kind: "event", latest: handler as (...args: unknown[]) => unknown, call: (...args) => made.latest(...args) };
    return made;
  });
  slot.latest = handler as (...args: unknown[]) => unknown;
  return slot.call as (...args: A) => R;
}

export function useExternalSlot<T>(subscribe: (notify: () => void) => () => void, getSnapshot: () => T): T {
  const slot = nextSlot<ExternalSlot>(() => ({ kind: "external", value: undefined, getSnapshot, subscribe, unsubscribe: undefined, subscribed: undefined }));
  slot.getSnapshot = getSnapshot;
  slot.subscribe = subscribe;
  slot.value = getSnapshot();
  return slot.value as T;
}

export function readContext<T>(context: Context<T>): T {
  let fiber = current?.parent ?? null;
  while (fiber) {
    if (fiber.kind === "provider" && fiber.type === context) return fiber.props.value as T;
    fiber = fiber.parent;
  }
  const root = current?.rootOf();
  const provided = root?.contexts?.get(context);
  return provided ? (provided() as T) : context.defaultValue;
}

export function renderComponent(fiber: Fiber): unknown {
  const previous = current;
  let rounds = 0;
  let output: unknown;
  try {
    do {
      fiber.renderPhaseUpdate = false;
      fiber.index = 0;
      current = fiber;
      output = (fiber.type as Component)(fiber.props, fiber.ref);
      if (++rounds > 25) throw new Error("Too many re-renders. React limits the number of renders to prevent an infinite loop.");
    } while (fiber.renderPhaseUpdate);
  } finally {
    current = previous;
  }
  fiber.dirty = false;
  return output;
}

function isElement(value: unknown): value is Element {
  return typeof value === "object" && value !== null && (value as Element).$$typeof === ELEMENT;
}

type Child = Element | string;

function flatten(output: unknown, into: Child[] = []): Child[] {
  if (output === null || output === undefined || typeof output === "boolean") return into;
  if (Array.isArray(output)) {
    for (const item of output) flatten(item, into);
    return into;
  }
  if (typeof output === "string" || typeof output === "number" || typeof output === "bigint") {
    into.push(String(output));
    return into;
  }
  if (isElement(output)) {
    into.push(output);
    return into;
  }
  if (typeof output === "object" && Symbol.iterator in output) {
    for (const item of output as Iterable<unknown>) flatten(item, into);
    return into;
  }
  throw new Error(`Objects are not valid as a React child (found: ${Object.prototype.toString.call(output)}).`);
}

function kindOf(type: unknown): FiberKind {
  if (typeof type === "string") return "host";
  if (typeof type === "function" && (type as ClassType).prototype?.isReactComponent) return "class";
  if (type === FRAGMENT) return "fragment";
  if (type === ACTIVITY) return "activity";
  if (type === PROFILER) return "profiler";
  if (typeof type === "object" && type !== null) {
    const tag = (type as { $$typeof?: symbol }).$$typeof;
    if (tag === CONTEXT) return "provider";
    if (tag === CONSUMER) return "consumer";
    if (tag === PORTAL) return "portal";
  }
  return "component";
}

function resolveType(type: unknown): { type: unknown; forward: boolean } {
  if (typeof type === "object" && type !== null) {
    const tag = (type as { $$typeof?: symbol }).$$typeof;
    if (tag === MEMO) return resolveType((type as { type: unknown }).type);
    if (tag === FORWARD_REF) return { type: (type as { render: unknown }).render, forward: true };
    if (tag === LAZY) {
      const lazy = type as { status: "pending" | "done" | "failed"; value: unknown };
      if (lazy.status === "done") return resolveType(lazy.value);
      throw new Error("React.lazy needs Suspense, which the NSH hooks layer does not do: import the component directly");
    }
  }
  return { type, forward: false };
}

export type Pass = { rendered: Fiber[]; removed: Fiber[]; toggled: Fiber[] };

function sameSlot(fiber: Fiber, child: Child): boolean {
  if (typeof child === "string") return fiber.kind === "text";
  return fiber.kind !== "text" && fiber.type === child.type && fiber.key === child.key;
}

function makeFiber(child: Child, parent: Fiber): Fiber {
  if (typeof child === "string") {
    const fiber = new Fiber("text", null, null, { children: child }, parent, parent.host);
    if (parent.host) fiber.node = parent.host.createText(child);
    return fiber;
  }
  const kind = kindOf(child.type);
  const fiber = new Fiber(kind, child.type, child.key, child.props, parent, parent.host);
  fiber.ref = child.ref;
  if (kind === "host" && parent.host) fiber.node = parent.host.createNode(child.type as string, fiber);
  return fiber;
}

export function reconcile(parent: Fiber, output: unknown, pass: Pass) {
  const unwrapped = isElement(output) && output.type === FRAGMENT && output.key === null ? output.props.children : output;
  const items = flatten(unwrapped);
  const previous = parent.children;
  const keyed = new Map<string, Fiber>();
  for (const [at, fiber] of previous.entries()) keyed.set(fiber.key !== null ? `k:${fiber.key}` : `i:${at}`, fiber);
  const next: Fiber[] = [];
  for (const [at, item] of items.entries()) {
    const key = typeof item !== "string" && item.key !== null ? `k:${item.key}` : `i:${at}`;
    const existing = keyed.get(key);
    let fiber: Fiber;
    if (existing && sameSlot(existing, item)) {
      keyed.delete(key);
      fiber = existing;
      if (typeof item === "string") {
        if (fiber.props.children !== item && fiber.host) fiber.host.setText(fiber.node, item);
        fiber.props = { children: item };
      } else {
        fiber.props = item.props;
        fiber.ref = item.ref;
      }
    } else {
      fiber = makeFiber(item, parent);
    }
    next.push(fiber);
  }
  for (const stale of keyed.values()) unmount(stale, pass);
  parent.children = next;
  for (const fiber of next) render(fiber, pass);
}

export function render(fiber: Fiber, pass: Pass) {
  switch (fiber.kind) {
    case "text":
      return;
    case "component": {
      const { type, forward } = resolveType(fiber.type);
      const previousType = fiber.type;
      fiber.type = type;
      const props = fiber.props;
      if (!forward && fiber.ref !== null && fiber.ref !== undefined) fiber.props = { ...props, ref: fiber.ref };
      const output = renderComponent(fiber);
      fiber.type = previousType;
      fiber.props = props;
      reconcile(fiber, output, pass);
      pass.rendered.push(fiber);
      return;
    }
    case "host": {
      if (fiber.host) fiber.host.setProps(fiber.node, fiber.type as string, fiber.props, fiber.committedProps);
      fiber.committedProps = fiber.props;
      reconcile(fiber, fiber.props.children, pass);
      pass.rendered.push(fiber);
      return;
    }
    case "class": {
      renderClass(fiber, pass);
      return;
    }
    case "activity": {
      const hidden = fiber.props.mode === "hidden";
      const changed = hidden !== fiber.hidden;
      fiber.hidden = hidden;
      reconcile(fiber, fiber.props.children, pass);
      if (changed) pass.toggled.push(fiber);
      pass.rendered.push(fiber);
      return;
    }
    case "portal": {
      reconcile(fiber, fiber.props.children, pass);
      return;
    }
    case "consumer": {
      const context = (fiber.type as { _context: Context<unknown> })._context;
      const previous = current;
      current = fiber;
      const value = readContext(context);
      current = previous;
      reconcile(fiber, (fiber.props.children as (value: unknown) => unknown)(value), pass);
      return;
    }
    default:
      reconcile(fiber, fiber.props.children, pass);
      return;
  }
}

function classUpdater(fiber: Fiber) {
  return {
    enqueue(partial: unknown, callback?: () => void) {
      if (!fiber.alive) return;
      fiber.classQueue.push({ partial, callback });
      schedule(fiber);
    },
    force() {
      fiber.forceUpdate = true;
      schedule(fiber);
    },
  };
}

function applyClassQueue(fiber: Fiber, instance: ClassInstance): Array<() => void> {
  const callbacks: Array<() => void> = [];
  let state = instance.state;
  for (const { partial, callback } of fiber.classQueue.splice(0)) {
    const next = typeof partial === "function" ? (partial as (state: unknown, props: Props) => unknown)(state, fiber.props) : partial;
    if (next !== null && next !== undefined) state = { ...(state as object), ...(next as object) };
    if (callback) callbacks.push(callback);
  }
  instance.state = state;
  return callbacks;
}

function renderClass(fiber: Fiber, pass: Pass) {
  const type = fiber.type as ClassType;
  let instance = fiber.instance;
  if (!instance) {
    instance = new type(fiber.props);
    instance.props = fiber.props;
    instance.updater = classUpdater(fiber);
    fiber.instance = instance;
    fiber.previous = null;
  } else {
    fiber.previous = { props: instance.props, state: instance.state };
  }
  const callbacks = applyClassQueue(fiber, instance);
  const derived = type.getDerivedStateFromProps?.(fiber.props, instance.state);
  if (derived !== null && derived !== undefined) instance.state = { ...(instance.state as object), ...(derived as object) };
  instance.props = fiber.props;
  fiber.dirty = false;
  fiber.forceUpdate = false;
  fiber.classCallbacks = callbacks;
  const output = instance.render();
  if (!type.getDerivedStateFromError) {
    reconcile(fiber, output, pass);
    pass.rendered.push(fiber);
    return;
  }
  const mark = pass.rendered.length;
  const removed = pass.removed.length;
  try {
    reconcile(fiber, output, pass);
  } catch (error) {
    pass.rendered.length = mark;
    pass.removed.length = removed;
    for (const child of fiber.children) unmount(child, pass);
    fiber.children = [];
    instance.state = { ...(instance.state as object), ...(type.getDerivedStateFromError(error) as object) };
    fiber.caught.push(error);
    reconcile(fiber, instance.render(), pass);
  }
  pass.rendered.push(fiber);
}

export function unmount(fiber: Fiber, pass: Pass) {
  if (!fiber.alive) return;
  for (const child of fiber.children) unmount(child, pass);
  fiber.alive = false;
  pass.removed.push(fiber);
}

export function hostNodes(fiber: Fiber, into: unknown[] = []): unknown[] {
  for (const child of fiber.children) {
    if (child.kind === "host" || child.kind === "text") into.push(child.node);
    else if (child.kind !== "portal") hostNodes(child, into);
  }
  return into;
}

function placeAll(fiber: Fiber, container: unknown) {
  const host = fiber.host;
  if (!host) return;
  const target = fiber.kind === "host" ? fiber.node : fiber.kind === "portal" ? fiber.props.containerInfo : container;
  if (fiber.kind === "host" || fiber.kind === "root" || fiber.kind === "portal") host.place(target, hostNodes(fiber));
  for (const child of fiber.children) if (child.kind !== "text") placeAll(child, target);
}

const pendingPassive: Array<() => void> = [];

function detachRef(fiber: Fiber) {
  const ref = fiber.attachedRef;
  fiber.attachedRef = null;
  if (fiber.refCleanup) {
    const cleanup = fiber.refCleanup;
    fiber.refCleanup = null;
    cleanup();
  } else if (typeof ref === "function") ref(null);
  else if (ref && typeof ref === "object") (ref as { current: unknown }).current = null;
}

function attachRef(fiber: Fiber) {
  if (fiber.attachedRef === fiber.ref) return;
  if (fiber.attachedRef) detachRef(fiber);
  const ref = fiber.ref;
  if (!ref) return;
  fiber.attachedRef = ref;
  if (typeof ref === "function") {
    const cleanup = ref(fiber.node);
    fiber.refCleanup = typeof cleanup === "function" ? (cleanup as () => void) : null;
  } else if (typeof ref === "object") (ref as { current: unknown }).current = fiber.node;
}

function insideHidden(fiber: Fiber): boolean {
  for (let at = fiber.parent; at; at = at.parent) if (at.kind === "activity" && at.hidden) return true;
  return false;
}

function subtree(fiber: Fiber, into: Fiber[] = []): Fiber[] {
  for (const child of fiber.children) {
    subtree(child, into);
    into.push(child);
  }
  return into;
}

function setDisplay(fiber: Fiber, hidden: boolean) {
  for (const node of hostNodes(fiber)) {
    const style = (node as { style?: { setProperty?(name: string, value: string, priority?: string): void; removeProperty?(name: string): void } }).style;
    if (!style) continue;
    if (hidden) style.setProperty?.("display", "none", "important");
    else style.removeProperty?.("display");
  }
}

export function commit(root: Fiber, container: unknown, pass: Pass) {
  for (const fiber of pass.rendered) {
    if (fiber.kind === "class" && fiber.mounted && fiber.previous && fiber.instance?.getSnapshotBeforeUpdate) {
      fiber.snapshot = fiber.instance.getSnapshotBeforeUpdate(fiber.previous.props, fiber.previous.state);
    }
  }
  pass.rendered = pass.rendered.filter((fiber) => !insideHidden(fiber) || fiber.kind === "host");
  const hiddenPassive: EffectSlot[] = [];
  for (const activity of pass.toggled) {
    const inner = subtree(activity);
    for (const fiber of inner) {
      for (const slot of fiber.slots) {
        if (slot.kind !== "effect") continue;
        slot.pending = true;
        if (!activity.hidden) continue;
        if (slot.phase === "passive") hiddenPassive.push(slot);
        else runDestroy(slot);
      }
    }
    setDisplay(activity, activity.hidden);
    if (!activity.hidden) for (const fiber of inner) if (!pass.rendered.includes(fiber)) pass.rendered.push(fiber);
  }
  if (root.host) {
    for (const fiber of pass.removed) if ((fiber.kind === "host" || fiber.kind === "text") && fiber.node) root.host.remove(fiber.node);
    placeAll(root, container);
  }
  const effectsOf = (fiber: Fiber, phase: EffectSlot["phase"]) =>
    fiber.slots.filter((slot): slot is EffectSlot => slot.kind === "effect" && slot.phase === phase);
  for (const fiber of pass.removed) {
    if (fiber.kind === "host" && fiber.attachedRef) detachRef(fiber);
    for (const slot of [...effectsOf(fiber, "insertion"), ...effectsOf(fiber, "layout")]) runDestroy(slot);
    for (const slot of fiber.slots) if (slot.kind === "external") slot.unsubscribe?.();
  }
  const removedPassive = [...pass.removed.flatMap((fiber) => effectsOf(fiber, "passive")), ...hiddenPassive];
  for (const phase of ["insertion", "layout"] as const) {
    for (const fiber of pass.rendered) for (const slot of effectsOf(fiber, phase)) if (slot.pending) runDestroy(slot);
    for (const fiber of pass.rendered) {
      if (phase === "layout" && fiber.kind === "host") attachRef(fiber);
      for (const slot of effectsOf(fiber, phase)) if (slot.pending) runCreate(slot);
    }
  }
  for (const fiber of pass.rendered) {
    if (fiber.kind !== "class" || !fiber.instance) continue;
    const instance = fiber.instance;
    if (!fiber.mounted) {
      fiber.mounted = true;
      instance.componentDidMount?.();
    } else if (fiber.previous) instance.componentDidUpdate?.(fiber.previous.props, fiber.previous.state, fiber.snapshot);
    for (const error of fiber.caught.splice(0)) instance.componentDidCatch?.(error, { componentStack: "" });
    for (const callback of fiber.classCallbacks.splice(0)) callback();
  }
  for (const fiber of pass.removed) if (fiber.kind === "class") fiber.instance?.componentWillUnmount?.();
  for (const fiber of pass.rendered) syncExternal(fiber);
  const profiled = new Set<Fiber>();
  for (const fiber of pass.rendered) for (let at = fiber.parent; at; at = at.parent) if (at.kind === "profiler") profiled.add(at);
  for (const profiler of profiled) {
    const phase = profiler.mounted ? "update" : "mount";
    profiler.mounted = true;
    (profiler.props.onRender as ((id: unknown, phase: string, actual: number, base: number, start: number, commit: number) => void) | undefined)?.(profiler.props.id, phase, 0, 0, 0, 0);
  }
  for (const fiber of pass.rendered) {
    if (!fiber.deferAfterCommit) continue;
    fiber.deferAfterCommit = false;
    schedule(fiber);
  }
  const passive = pass.rendered.flatMap((fiber) => effectsOf(fiber, "passive").filter((slot) => slot.pending));
  if (removedPassive.length === 0 && passive.length === 0) return;
  for (const slot of passive) slot.pending = false;
  pendingPassive.push(() => {
    for (const slot of removedPassive) runDestroy(slot);
    for (const slot of passive) runDestroy(slot);
    for (const slot of passive) runCreate(slot);
  });
  schedulePassive();
}

function syncExternal(fiber: Fiber) {
  for (const slot of fiber.slots) {
    if (slot.kind !== "external") continue;
    if (slot.subscribed !== slot.subscribe) {
      slot.unsubscribe?.();
      slot.subscribed = slot.subscribe;
      slot.unsubscribe = slot.subscribe(() => {
        if (!Object.is(slot.getSnapshot(), slot.value)) schedule(fiber);
      });
    }
    if (!Object.is(slot.getSnapshot(), slot.value)) schedule(fiber);
  }
}

function runDestroy(slot: EffectSlot) {
  const destroy = slot.destroy;
  slot.destroy = undefined;
  destroy?.();
}

function runCreate(slot: EffectSlot) {
  slot.pending = false;
  const made = slot.create();
  slot.destroy = typeof made === "function" ? (made as () => void) : undefined;
}

let passiveScheduled = false;
let actDepth = 0;

function schedulePassive() {
  if (passiveScheduled || actDepth > 0) return;
  passiveScheduled = true;
  queueMicrotask(() => {
    passiveScheduled = false;
    flushPassive();
  });
}

export function flushPassive(): boolean {
  if (pendingPassive.length === 0) return false;
  const runs = pendingPassive.splice(0);
  for (const run of runs) run();
  return true;
}

export function enterAct(): void {
  actDepth++;
}

export function leaveAct(): void {
  actDepth--;
}

export function actScope<T>(run: () => T): T {
  actDepth++;
  try {
    return run();
  } finally {
    actDepth--;
  }
}

export function inAct(): boolean {
  return actDepth > 0;
}
