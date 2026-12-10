export const ELEMENT: unique symbol = Symbol.for("react.transitional.element");
export const FRAGMENT: unique symbol = Symbol.for("react.fragment");
export const ACTIVITY: unique symbol = Symbol.for("react.activity");
export const PROFILER: unique symbol = Symbol.for("react.profiler");
export const CONTEXT: unique symbol = Symbol.for("react.context");
export const CONSUMER: unique symbol = Symbol.for("react.consumer");
export const FORWARD_REF: unique symbol = Symbol.for("react.forward_ref");
export const MEMO: unique symbol = Symbol.for("react.memo");
export const LAZY: unique symbol = Symbol.for("react.lazy");
export const PORTAL: unique symbol = Symbol.for("react.portal");

export interface HostNode {
  readonly nodeType?: number;
}

export type RefObject<T> = { current: T };
export type RefCallback<T> = (value: T | null) => void | (() => void);
export type Ref<T = HostNode> = RefObject<T | null> | RefCallback<T> | null | undefined;

export type Node = Element | string | number | bigint | boolean | null | undefined | Iterable<Node>;

export type ChildFunction = (value: never) => Node;

export interface Props {
  readonly children?: Node | ChildFunction;
  readonly ref?: Ref;
}

export type ChildrenProps = Props;

export type FunctionComponent = (props: Props, ref: Ref) => Node;

export interface ClassUpdater {
  schedule(): void;
}

export interface ClassInstance {
  updater?: ClassUpdater;
  renderWith(props: Props, mounting: boolean): Node;
  canRecover(): boolean;
  recover(cause: unknown): void;
  snapshotBeforeUpdate(): void;
  afterCommit(mounting: boolean): void;
  componentWillUnmount?(): void;
}

export type ClassType = new (props: Props) => ClassInstance;

export type Context<T> = {
  $$typeof: typeof CONTEXT;
  defaultValue: T;
  provided: Array<() => T>;
  Provider: Context<T>;
  Consumer: ConsumerType<T>;
  displayName?: string;
};

export type ConsumerType<T> = { $$typeof: typeof CONSUMER; context: Context<T> };
export type ForwardRefType = { $$typeof: typeof FORWARD_REF; render: FunctionComponent };
export type MemoType = { $$typeof: typeof MEMO; type: ElementType };
export type LazyType = { $$typeof: typeof LAZY; status: "pending" | "done" | "failed"; value: ElementType | null };
export type PortalType = { $$typeof: typeof PORTAL };

export type ExoticType = Context<unknown> | ConsumerType<unknown> | ForwardRefType | MemoType | LazyType | PortalType;

export type ElementType = string | typeof FRAGMENT | typeof ACTIVITY | typeof PROFILER | FunctionComponent | ClassType | ExoticType;

export type Element = {
  $$typeof: typeof ELEMENT;
  type: ElementType;
  key: string | null;
  ref: Ref;
  props: Props;
};

export const PORTAL_TYPE: PortalType = { $$typeof: PORTAL };

type ConsumerProps<T> = { children: (value: T) => Node };
type ActivityProps = ChildrenProps & { mode?: "visible" | "hidden" };
type ProfilerProps = ChildrenProps & { id?: string; onRender?: (id: string | undefined, phase: "mount" | "update", actual: number, base: number, start: number, commit: number) => void };
type PortalProps = ChildrenProps & { containerInfo: HostNode };

export type Deps = readonly unknown[] | undefined | null;

type Update<S, A> = { action: A; eager: { value: S } | null };

type SlotKind = "state" | "effect" | "memo" | "ref" | "external" | "id" | "deferred" | "event";
interface SlotRecord {
  kind: SlotKind;
}

type StateSlot<S, A> = SlotRecord & { state: S; queue: Array<Update<S, A>>; reducer: (state: S, action: A) => S; dispatch: (action: A) => void };
type EffectResult = void | (() => void);
type EffectSlot = SlotRecord & {
  phase: "insertion" | "layout" | "passive";
  create: () => EffectResult;
  destroy: (() => void) | undefined;
  deps: Deps;
  pending: boolean;
};
type MemoSlot<T> = SlotRecord & { deps: Deps; value: { held: T } | null };
type RefSlot<T> = SlotRecord & { ref: RefObject<T> };
type ExternalSlot<T> = SlotRecord & {
  value: T;
  getSnapshot: () => T;
  subscribe: (notify: () => void) => () => void;
  unsubscribe: (() => void) | undefined;
  subscribed: ((notify: () => void) => () => void) | undefined;
};
type IdSlot = SlotRecord & { id: string };
type DeferredSlot<T> = SlotRecord & { value: T; advance: boolean };
type EventSlot<A extends unknown[], R> = SlotRecord & { latest: (...args: A) => R; call: (...args: A) => R };

const isEffect = (slot: SlotRecord): slot is EffectSlot => slot.kind === "effect";
const isExternal = (slot: SlotRecord): slot is ExternalSlot<unknown> => slot.kind === "external";

export type HostAdapter = {
  createNode(type: string, fiber: Fiber): HostNode;
  createText(text: string): HostNode;
  setText(node: HostNode, text: string): void;
  setProps(node: HostNode, type: string, next: Props, previous: Props | null): void;
  place(parent: HostNode, children: HostNode[]): void;
  remove(node: HostNode): void;
  hide(node: HostNode, hidden: boolean): void;
};

export type FiberKind = "root" | "component" | "class" | "host" | "text" | "fragment" | "provider" | "consumer" | "portal" | "activity" | "profiler";

export class Fiber {
  kind: FiberKind;
  type: ElementType | null;
  key: string | null;
  props: Props;
  text = "";
  ref: Ref = null;
  parent: Fiber | null;
  children: Fiber[] = [];
  slots: SlotRecord[] = [];
  index = 0;
  node: HostNode | null = null;
  alive = true;
  dirty = false;
  renderPhaseUpdate = false;
  host: HostAdapter | null;
  request: ((fiber: Fiber) => void) | null = null;
  committedProps: Props | null = null;
  instance: ClassInstance | null = null;
  mounted = false;
  deferAfterCommit = false;
  attachedRef: Ref = null;
  refCleanup: (() => void) | null = null;
  hidden = false;

  constructor(kind: FiberKind, type: ElementType | null, key: string | null, props: Props, parent: Fiber | null, host: HostAdapter | null) {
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

export function childrenOf(props: Props): Node {
  const children = props.children;
  if (children instanceof Function) throw new Error("Functions are not valid as a React child.");
  return children;
}

let current: Fiber | null = null;
let idCounter = 0;

export function currentFiber(): Fiber | null {
  return current;
}

function hostFiber(): Fiber {
  const fiber = current;
  if (!fiber) throw new Error("A React hook was called outside a component or useHook: call it inside a reactive function hosted by useHook (packages/nsh/DOCUMENTATION.md, Hooks)");
  return fiber;
}

function nextSlot<S extends SlotRecord>(make: () => S): S {
  const fiber = hostFiber();
  const at = fiber.index++;
  const existing = fiber.slots[at];
  if (existing) {
    // SAFETY: hooks run in the same order on every render (React's rules of hooks), so the slot at this index was made by this same hook call with the same type.
    return existing as S;
  }
  const made = make();
  fiber.slots[at] = made;
  return made;
}

const depsChanged = (previous: Deps, next: Deps) =>
  !previous || !next || previous.length !== next.length || next.some((value, at) => !Object.is(value, previous[at]));

function schedule(fiber: Fiber) {
  if (!fiber.alive) return;
  fiber.dirty = true;
  fiber.rootOf().request?.(fiber);
}

export function useReducerSlot<S, A>(reducer: (state: S, action: A) => S, initial: () => S): [S, (action: A) => void] {
  const fiber = hostFiber();
  const slot = nextSlot(() => {
    const made: StateSlot<S, A> = { kind: "state", state: initial(), queue: [], reducer, dispatch: () => undefined };
    made.dispatch = (action) => {
      if (!fiber.alive) return;
      if (current === fiber) {
        made.queue.push({ action, eager: null });
        fiber.renderPhaseUpdate = true;
        return;
      }
      if (made.queue.length === 0 && !fiber.dirty) {
        const eager = made.reducer(made.state, action);
        if (Object.is(eager, made.state)) return;
        made.queue.push({ action, eager: { value: eager } });
      } else {
        made.queue.push({ action, eager: null });
      }
      schedule(fiber);
    };
    return made;
  });
  slot.reducer = reducer;
  if (slot.queue.length > 0) {
    let state = slot.state;
    for (const update of slot.queue) state = update.eager ? update.eager.value : reducer(state, update.action);
    slot.queue = [];
    slot.state = state;
  }
  return [slot.state, slot.dispatch];
}

export type SetStateAction<S> = S | ((previous: S) => S);

const applyAction = <S>(state: S, action: SetStateAction<S>): S => (action instanceof Function ? action(state) : action);

export function useStateSlot<S>(initial: S | (() => S)): [S, (action: SetStateAction<S>) => void] {
  return useReducerSlot<S, SetStateAction<S>>(applyAction, () => (initial instanceof Function ? initial() : initial));
}

export function useEffectSlot(phase: EffectSlot["phase"], create: () => EffectResult, deps: Deps) {
  const slot = nextSlot<EffectSlot>(() => ({ kind: "effect", phase, create, destroy: undefined, deps: undefined, pending: true }));
  if (slot.pending || depsChanged(slot.deps, deps)) {
    slot.create = create;
    slot.deps = deps;
    slot.pending = true;
  }
}

export function useMemoSlot<T>(factory: () => T, deps: Deps): T {
  const slot = nextSlot<MemoSlot<T>>(() => ({ kind: "memo", deps: undefined, value: null }));
  if (!slot.value || depsChanged(slot.deps, deps)) {
    slot.value = { held: factory() };
    slot.deps = deps ?? null;
  }
  return slot.value.held;
}

export function useRefSlot<T>(initial: T): RefObject<T> {
  return nextSlot<RefSlot<T>>(() => ({ kind: "ref", ref: { current: initial } })).ref;
}

export function useIdSlot(): string {
  return nextSlot<IdSlot>(() => ({ kind: "id", id: `«r${(idCounter++).toString(36)}»` })).id;
}

export function useDeferredSlot<T>(value: T, initial?: T): T {
  const fiber = hostFiber();
  const slot = nextSlot<DeferredSlot<T>>(() => ({ kind: "deferred", value: initial === undefined ? value : initial, advance: initial !== undefined }));
  if (slot.advance) {
    slot.advance = false;
    slot.value = value;
    return value;
  }
  if (!Object.is(slot.value, value)) {
    slot.advance = true;
    fiber.deferAfterCommit = true;
  }
  return slot.value;
}

export function useEventSlot<A extends unknown[], R>(handler: (...args: A) => R): (...args: A) => R {
  const slot = nextSlot<EventSlot<A, R>>(() => {
    const made: EventSlot<A, R> = { kind: "event", latest: handler, call: (...args) => made.latest(...args) };
    return made;
  });
  slot.latest = handler;
  return slot.call;
}

export function useExternalSlot<T>(subscribe: (notify: () => void) => () => void, getSnapshot: () => T): T {
  const slot = nextSlot<ExternalSlot<T>>(() => ({ kind: "external", value: getSnapshot(), getSnapshot, subscribe, unsubscribe: undefined, subscribed: undefined }));
  slot.getSnapshot = getSnapshot;
  slot.subscribe = subscribe;
  slot.value = getSnapshot();
  return slot.value;
}

export function readContext<T>(context: Context<T>): T {
  for (let fiber = current?.parent ?? null; fiber; fiber = fiber.parent) {
    if (fiber.kind === "provider" && fiber.type === context) {
      // SAFETY: a provider fiber's type is the context it provides, and its props are that context's provider props, whose value is a T.
      return (fiber.props as { value: T }).value;
    }
  }
  const provided = context.provided.at(-1);
  return provided ? provided() : context.defaultValue;
}

export function renderComponent(fiber: Fiber, component: FunctionComponent, props: Props): Node {
  const previous = current;
  let rounds = 0;
  let output: Node;
  try {
    do {
      fiber.renderPhaseUpdate = false;
      fiber.index = 0;
      current = fiber;
      output = component(props, fiber.ref);
      if (++rounds > 25) throw new Error("Too many re-renders. React limits the number of renders to prevent an infinite loop.");
    } while (fiber.renderPhaseUpdate);
  } finally {
    current = previous;
  }
  fiber.dirty = false;
  return output;
}

export function isElement(value: Node): value is Element {
  return value instanceof Object && "$$typeof" in value && value.$$typeof === ELEMENT;
}

type Child = Element | string;

function flatten(output: Node, into: Child[] = []): Child[] {
  if (output === null || output === undefined || output === true || output === false) return into;
  if (isElement(output)) {
    into.push(output);
    return into;
  }
  if (output instanceof Object) {
    if (!(Symbol.iterator in output)) throw new Error(`Objects are not valid as a React child (found: ${Object.prototype.toString.call(output)}).`);
    for (const item of output) flatten(item, into);
    return into;
  }
  into.push(String(output));
  return into;
}

function isExotic(type: ElementType): type is ExoticType {
  return type instanceof Object && "$$typeof" in type;
}

function isClass(type: FunctionComponent | ClassType): type is ClassType {
  const prototype: Props | undefined = type.prototype;
  return prototype !== undefined && "isReactComponent" in prototype;
}

function kindOf(type: ElementType): FiberKind {
  if (type === FRAGMENT) return "fragment";
  if (type === ACTIVITY) return "activity";
  if (type === PROFILER) return "profiler";
  if (type instanceof Function) return isClass(type) ? "class" : "component";
  if (isExotic(type)) {
    if (type.$$typeof === CONTEXT) return "provider";
    if (type.$$typeof === CONSUMER) return "consumer";
    if (type.$$typeof === PORTAL) return "portal";
    return "component";
  }
  return "host";
}

type ResolvedComponent = { component: FunctionComponent; forward: boolean };

function resolveComponent(type: ElementType): ResolvedComponent {
  if (type instanceof Function && !isClass(type)) return { component: type, forward: false };
  if (isExotic(type)) {
    if (type.$$typeof === MEMO) return resolveComponent(type.type);
    if (type.$$typeof === FORWARD_REF) return { component: type.render, forward: true };
    if (type.$$typeof === LAZY) {
      if (type.status === "done" && type.value !== null) return resolveComponent(type.value);
      throw new Error("React.lazy needs Suspense, which the NSH hooks layer does not do: import the component directly");
    }
  }
  throw new Error("This element type is not a function component");
}

function resolveClass(type: ElementType): ClassType {
  if (type instanceof Function && isClass(type)) return type;
  if (isExotic(type) && type.$$typeof === MEMO) return resolveClass(type.type);
  throw new Error("This element type is not a class component");
}

export type Pass = { rendered: Fiber[]; removed: Fiber[]; toggled: Fiber[] };

function sameSlot(fiber: Fiber, child: Child): boolean {
  if (!isElement(child)) return fiber.kind === "text";
  return fiber.kind !== "text" && fiber.type === child.type && fiber.key === child.key;
}

function makeFiber(child: Child, parent: Fiber): Fiber {
  if (!isElement(child)) {
    const fiber = new Fiber("text", null, null, {}, parent, parent.host);
    fiber.text = child;
    if (parent.host) fiber.node = parent.host.createText(child);
    return fiber;
  }
  const kind = kindOf(child.type);
  const fiber = new Fiber(kind, child.type, child.key, child.props, parent, parent.host);
  fiber.ref = child.ref;
  if (kind === "host" && parent.host) fiber.node = parent.host.createNode(String(child.type), fiber);
  return fiber;
}

export function reconcile(parent: Fiber, output: Node, pass: Pass) {
  const unwrapped = isElement(output) && output.type === FRAGMENT && output.key === null ? childrenOf(output.props) : output;
  const items = flatten(unwrapped);
  const keyed = new Map<string, Fiber>();
  for (const [at, fiber] of parent.children.entries()) keyed.set(fiber.key !== null ? `k:${fiber.key}` : `i:${at}`, fiber);
  const next: Fiber[] = [];
  for (const [at, item] of items.entries()) {
    const key = isElement(item) && item.key !== null ? `k:${item.key}` : `i:${at}`;
    const existing = keyed.get(key);
    let fiber: Fiber;
    if (existing && sameSlot(existing, item)) {
      keyed.delete(key);
      fiber = existing;
      if (!isElement(item)) {
        if (fiber.text !== item && fiber.host && fiber.node) fiber.host.setText(fiber.node, item);
        fiber.text = item;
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

function renderConsumer<T>(consumer: ConsumerType<T>, props: Props): Node {
  // SAFETY: only Consumer elements make consumer fibers, and their child is the render function ConsumerProps names for the consumer's context.
  return (props as ConsumerProps<T>).children(readContext(consumer.context));
}

function profilerProps(fiber: Fiber): ProfilerProps {
  // SAFETY: only Profiler elements make profiler fibers, and their props are ProfilerProps.
  return fiber.props as ProfilerProps;
}

export function render(fiber: Fiber, pass: Pass) {
  const type = fiber.type;
  switch (fiber.kind) {
    case "text":
    case "root":
      return;
    case "component": {
      if (type === null) return;
      const { component, forward } = resolveComponent(type);
      const props = !forward && fiber.ref ? { ...fiber.props, ref: fiber.ref } : fiber.props;
      reconcile(fiber, renderComponent(fiber, component, props), pass);
      pass.rendered.push(fiber);
      return;
    }
    case "host": {
      if (fiber.host && fiber.node) fiber.host.setProps(fiber.node, String(type), fiber.props, fiber.committedProps);
      fiber.committedProps = fiber.props;
      reconcile(fiber, childrenOf(fiber.props), pass);
      pass.rendered.push(fiber);
      return;
    }
    case "class":
      renderClass(fiber, pass);
      return;
    case "activity": {
      // SAFETY: only Activity elements make activity fibers, and their props are ActivityProps.
      const hidden = (fiber.props as ActivityProps).mode === "hidden";
      const changed = hidden !== fiber.hidden;
      fiber.hidden = hidden;
      reconcile(fiber, childrenOf(fiber.props), pass);
      if (changed) pass.toggled.push(fiber);
      pass.rendered.push(fiber);
      return;
    }
    case "consumer": {
      if (type === null || !isExotic(type) || type.$$typeof !== CONSUMER) return;
      const previous = current;
      current = fiber;
      const output = renderConsumer(type, fiber.props);
      current = previous;
      reconcile(fiber, output, pass);
      return;
    }
    default:
      reconcile(fiber, childrenOf(fiber.props), pass);
      return;
  }
}

function renderClass(fiber: Fiber, pass: Pass) {
  if (fiber.type === null) return;
  let instance = fiber.instance;
  const mounting = !instance;
  if (!instance) {
    instance = new (resolveClass(fiber.type))(fiber.props);
    instance.updater = { schedule: () => schedule(fiber) };
    fiber.instance = instance;
  }
  fiber.dirty = false;
  const output = instance.renderWith(fiber.props, mounting);
  if (!instance.canRecover()) {
    reconcile(fiber, output, pass);
    pass.rendered.push(fiber);
    return;
  }
  const mark = pass.rendered.length;
  const removed = pass.removed.length;
  try {
    reconcile(fiber, output, pass);
  } catch (cause) {
    pass.rendered.length = mark;
    pass.removed.length = removed;
    for (const child of fiber.children) unmount(child, pass);
    fiber.children = [];
    instance.recover(cause);
    reconcile(fiber, instance.renderWith(fiber.props, false), pass);
  }
  pass.rendered.push(fiber);
}

export function unmount(fiber: Fiber, pass: Pass) {
  if (!fiber.alive) return;
  for (const child of fiber.children) unmount(child, pass);
  fiber.alive = false;
  pass.removed.push(fiber);
}

export function hostNodes(fiber: Fiber, into: HostNode[] = []): HostNode[] {
  for (const child of fiber.children) {
    if (child.kind === "host" || child.kind === "text") {
      if (child.node) into.push(child.node);
    } else if (child.kind !== "portal") hostNodes(child, into);
  }
  return into;
}

function placeAll(fiber: Fiber, container: HostNode | null) {
  const host = fiber.host;
  if (!host) return;
  // SAFETY: only portal elements make portal fibers, and their props are PortalProps.
  const target = fiber.kind === "host" ? fiber.node : fiber.kind === "portal" ? (fiber.props as PortalProps).containerInfo : container;
  if (target && (fiber.kind === "host" || fiber.kind === "root" || fiber.kind === "portal")) host.place(target, hostNodes(fiber));
  for (const child of fiber.children) if (child.kind !== "text") placeAll(child, target);
}

const pendingPassive: Array<() => void> = [];

function detachRef(fiber: Fiber) {
  const ref = fiber.attachedRef;
  fiber.attachedRef = null;
  const cleanup = fiber.refCleanup;
  fiber.refCleanup = null;
  if (cleanup) cleanup();
  else if (ref instanceof Function) ref(null);
  else if (ref) ref.current = null;
}

function attachRef(fiber: Fiber) {
  if (fiber.attachedRef === fiber.ref) return;
  if (fiber.attachedRef) detachRef(fiber);
  const ref = fiber.ref;
  if (!ref) return;
  fiber.attachedRef = ref;
  if (ref instanceof Function) {
    const cleanup = ref(fiber.node);
    fiber.refCleanup = cleanup instanceof Function ? cleanup : null;
  } else ref.current = fiber.node;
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

const effectsOf = (fiber: Fiber, phase: EffectSlot["phase"]) =>
  fiber.slots.filter(isEffect).filter((slot) => slot.phase === phase);

export function commit(root: Fiber, container: HostNode | null, pass: Pass) {
  for (const fiber of pass.rendered) if (fiber.kind === "class" && fiber.mounted) fiber.instance?.snapshotBeforeUpdate();
  pass.rendered = pass.rendered.filter((fiber) => !insideHidden(fiber) || fiber.kind === "host");
  const hiddenPassive: EffectSlot[] = [];
  for (const activity of pass.toggled) {
    const inner = subtree(activity);
    for (const fiber of inner) {
      for (const slot of fiber.slots.filter(isEffect)) {
        slot.pending = true;
        if (!activity.hidden) continue;
        if (slot.phase === "passive") hiddenPassive.push(slot);
        else runDestroy(slot);
      }
    }
    if (root.host) for (const node of hostNodes(activity)) root.host.hide(node, activity.hidden);
    if (!activity.hidden) for (const fiber of inner) if (!pass.rendered.includes(fiber)) pass.rendered.push(fiber);
  }
  if (root.host) {
    for (const fiber of pass.removed) if ((fiber.kind === "host" || fiber.kind === "text") && fiber.node) root.host.remove(fiber.node);
    placeAll(root, container);
  }
  for (const fiber of pass.removed) {
    if (fiber.kind === "host" && fiber.attachedRef) detachRef(fiber);
    for (const slot of [...effectsOf(fiber, "insertion"), ...effectsOf(fiber, "layout")]) runDestroy(slot);
    for (const slot of fiber.slots.filter(isExternal)) slot.unsubscribe?.();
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
    const instance = fiber.instance;
    if (fiber.kind !== "class" || !instance) continue;
    instance.afterCommit(!fiber.mounted);
    fiber.mounted = true;
  }
  for (const fiber of pass.removed) if (fiber.kind === "class") fiber.instance?.componentWillUnmount?.();
  for (const fiber of pass.rendered) syncExternal(fiber);
  const profiled = new Set<Fiber>();
  for (const fiber of pass.rendered) for (let at = fiber.parent; at; at = at.parent) if (at.kind === "profiler") profiled.add(at);
  for (const profiler of profiled) {
    const phase = profiler.mounted ? "update" : "mount";
    profiler.mounted = true;
    const props = profilerProps(profiler);
    props.onRender?.(props.id, phase, 0, 0, 0, 0);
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
  for (const slot of fiber.slots.filter(isExternal)) {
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
  slot.destroy = made instanceof Function ? made : undefined;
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
