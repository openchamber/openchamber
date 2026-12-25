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

export type ConsumerProps<T> = { children: (value: T) => Node };
export type ActivityProps = ChildrenProps & { mode?: "visible" | "hidden" };
export type ProfilerProps = ChildrenProps & { id?: string; onRender?: (id: string | undefined, phase: "mount" | "update", actual: number, base: number, start: number, commit: number) => void };
export type PortalProps = ChildrenProps & { containerInfo: HostNode };

export type Deps = readonly unknown[] | undefined | null;

type Update<S, A> = { action: A; eager: { value: S } | null };

type SlotKind = "state" | "effect" | "memo" | "ref" | "external" | "id" | "deferred" | "event";
export interface SlotRecord {
  kind: SlotKind;
}

export type StateSlot<S, A> = SlotRecord & { state: S; queue: Array<Update<S, A>>; reducer: (state: S, action: A) => S; dispatch: (action: A) => void };
export type EffectResult = void | (() => void);
export type EffectSlot = SlotRecord & {
  phase: "insertion" | "layout" | "passive";
  create: () => EffectResult;
  destroy: (() => void) | undefined;
  deps: Deps;
  pending: boolean;
};
export type MemoSlot<T> = SlotRecord & { deps: Deps; value: { held: T } | null };
export type RefSlot<T> = SlotRecord & { ref: RefObject<T> };
export type ExternalSlot<T> = SlotRecord & {
  value: T;
  getSnapshot: () => T;
  subscribe: (notify: () => void) => () => void;
  unsubscribe: (() => void) | undefined;
  subscribed: ((notify: () => void) => () => void) | undefined;
};
export type IdSlot = SlotRecord & { id: string };
export type DeferredSlot<T> = SlotRecord & { value: T; advance: boolean };
export type EventSlot<A extends unknown[], R> = SlotRecord & { latest: (...args: A) => R; call: (...args: A) => R };

export const isEffect = (slot: SlotRecord): slot is EffectSlot => slot.kind === "effect";
export const isExternal = (slot: SlotRecord): slot is ExternalSlot<unknown> => slot.kind === "external";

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
