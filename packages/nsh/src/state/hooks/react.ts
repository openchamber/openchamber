import {
  ACTIVITY,
  CONSUMER,
  CONTEXT,
  currentFiber,
  ELEMENT,
  FORWARD_REF,
  FRAGMENT,
  LAZY,
  MEMO,
  PROFILER,
  readContext,
  useDeferredSlot,
  useEffectSlot,
  useEventSlot,
  useExternalSlot,
  useIdSlot,
  useMemoSlot,
  useReducerSlot,
  useRefSlot,
  useStateSlot,
  type ClassUpdater,
  type Context,
  type Deps,
  type Element,
  type ElementType,
  type ForwardRefType,
  type FunctionComponent,
  type LazyType,
  type MemoType,
  type Node,
  type Props,
  type Ref,
  type RefObject,
  type SetStateAction,
} from "./fiber";
import { act } from "./roots";

type EffectCallback = () => void | (() => void);

export type ElementConfig = { key?: string | number | bigint | null; ref?: Ref } & Props;

export const Fragment = FRAGMENT;
export const StrictMode = FRAGMENT;
export const Suspense = FRAGMENT;
export const Activity = ACTIVITY;
export const Profiler = PROFILER;
export const version = "19.2.4-nsh";

type StateUpdate<P, S> = Partial<S> | ((state: S, props: P) => Partial<S> | null) | null;

type ComponentStatics<P, S> = {
  getDerivedStateFromProps?(props: P, state: S): Partial<S> | null;
  getDerivedStateFromError?(cause: unknown): Partial<S>;
};

export class Component<P extends Props = Props, S extends Props = Props> {
  static readonly isReactClass = true;
  static defaultProps?: Props;
  props: P;
  declare state: S;
  updater?: ClassUpdater;
  #queue: Array<{ update: StateUpdate<P, S>; callback?: () => void }> = [];
  #callbacks: Array<() => void> = [];
  #previous: { props: P; state: S } | null = null;
  #snapshot: Props | null | undefined = undefined;
  #caught: Array<{ cause: unknown }> = [];

  constructor(props: P) {
    this.props = props;
  }

  componentDidMount?(): void;
  componentDidUpdate?(previousProps: P, previousState: S, snapshot: Props | null | undefined): void;
  getSnapshotBeforeUpdate?(previousProps: P, previousState: S): Props | null;
  componentDidCatch?(cause: unknown, info: { componentStack: string }): void;

  setState(update: StateUpdate<P, S>, callback?: () => void): void {
    this.#queue.push({ update, callback });
    this.updater?.schedule();
  }

  forceUpdate(): void {
    this.updater?.schedule();
  }

  render(): Node {
    return null;
  }

  #statics(): ComponentStatics<P, S> {
    // SAFETY: an instance's constructor is its component class, whose static lifecycle methods take this class's props and state.
    return this.constructor as ComponentStatics<P, S>;
  }

  #merge(partial: Partial<S> | null): void {
    if (partial !== null) this.state = { ...this.state, ...partial };
  }

  renderWith(props: Props, mounting: boolean): Node {
    this.#previous = mounting ? null : { props: this.props, state: this.state };
    // SAFETY: the fiber renders this instance with the props of the element that names this class, which are the class's props.
    const next = props as P;
    for (const { update, callback } of this.#queue.splice(0)) {
      this.#merge(update instanceof Function ? update(this.state, next) : update);
      if (callback) this.#callbacks.push(callback);
    }
    const derived = this.#statics().getDerivedStateFromProps?.(next, this.state);
    if (derived) this.#merge(derived);
    this.props = next;
    return this.render();
  }

  canRecover(): boolean {
    return this.#statics().getDerivedStateFromError !== undefined;
  }

  recover(cause: unknown): void {
    const recovered = this.#statics().getDerivedStateFromError?.(cause);
    if (recovered) this.#merge(recovered);
    this.#caught.push({ cause });
  }

  snapshotBeforeUpdate(): void {
    const previous = this.#previous;
    this.#snapshot = previous && this.getSnapshotBeforeUpdate ? this.getSnapshotBeforeUpdate(previous.props, previous.state) : undefined;
  }

  afterCommit(mounting: boolean): void {
    const previous = this.#previous;
    if (mounting) this.componentDidMount?.();
    else if (previous) this.componentDidUpdate?.(previous.props, previous.state, this.#snapshot);
    for (const { cause } of this.#caught.splice(0)) this.componentDidCatch?.(cause, { componentStack: "" });
    for (const callback of this.#callbacks.splice(0)) callback();
  }
}

Object.defineProperty(Component.prototype, "isReactComponent", { value: {} });

export class PureComponent<P extends Props = Props, S extends Props = Props> extends Component<P, S> {}

export function lazy(load: () => Promise<{ default: ElementType }>): LazyType {
  const lazy: LazyType = { $$typeof: LAZY, status: "pending", value: null };
  load().then(
    (module) => {
      lazy.status = "done";
      lazy.value = module.default;
    },
    () => {
      lazy.status = "failed";
    },
  );
  return lazy;
}

function defaultsOf(type: ElementType): Props | undefined {
  return type instanceof Function && "defaultProps" in type && type.defaultProps instanceof Object ? type.defaultProps : undefined;
}

function withChildren(props: Props, children: Node[]): Props {
  if (children.length === 0) return props;
  return { ...props, children: children.length === 1 ? children[0] : children };
}

function withDefaults(type: ElementType, props: Props): Props {
  const defaults = defaultsOf(type);
  if (!defaults) return props;
  const own = new Map(Object.entries(props));
  const missing = Object.entries(defaults).filter(([name]) => own.get(name) === undefined);
  return missing.length === 0 ? props : { ...props, ...Object.fromEntries(missing) };
}

export function createElement(type: ElementType, config?: ElementConfig | null, ...children: Node[]): Element {
  const { key = null, ref = null, ...rest } = config ?? {};
  return { $$typeof: ELEMENT, type, key: key === null ? null : String(key), ref, props: withDefaults(type, withChildren(rest, children)) };
}

export function isValidElement(value: {} | null | undefined): value is Element {
  return value instanceof Object && "$$typeof" in value && value.$$typeof === ELEMENT;
}

export function cloneElement(element: Element, config?: ElementConfig | null, ...children: Node[]): Element {
  const { key = element.key, ref = element.ref, ...rest } = config ?? {};
  const props = withChildren({ ...element.props, ...rest }, children);
  return { $$typeof: ELEMENT, type: element.type, key: key === null ? null : String(key), ref, props };
}

export function createContext<T>(defaultValue: T): Context<T> {
  const context: Context<T> = {
    $$typeof: CONTEXT,
    defaultValue,
    provided: [],
    get Provider() {
      return context;
    },
    Consumer: { $$typeof: CONSUMER, get context() {
      return context;
    } },
  };
  return context;
}

export function forwardRef(render: FunctionComponent): ForwardRefType {
  return { $$typeof: FORWARD_REF, render };
}

export function memo(type: ElementType): MemoType {
  return { $$typeof: MEMO, type };
}

export function createRef<T>(): RefObject<T | null> {
  return { current: null };
}

export function useState<S>(initial: S | (() => S)): [S, (action: SetStateAction<S>) => void] {
  return useStateSlot(initial);
}

export function useReducer<S, A>(reducer: (state: S, action: A) => S, initialArg: S, init?: (arg: S) => S): [S, (action: A) => void] {
  return useReducerSlot(reducer, () => (init ? init(initialArg) : initialArg));
}

export function useEffect(create: EffectCallback, deps?: Deps): void {
  useEffectSlot("passive", create, deps);
}

export function useLayoutEffect(create: EffectCallback, deps?: Deps): void {
  useEffectSlot("layout", create, deps);
}

export function useInsertionEffect(create: EffectCallback, deps?: Deps): void {
  useEffectSlot("insertion", create, deps);
}

export function useMemo<T>(factory: () => T, deps: Deps): T {
  return currentFiber() ? useMemoSlot(factory, deps) : factory();
}

export function useCallback<T>(callback: T, deps: Deps): T {
  return currentFiber() ? useMemoSlot(() => callback, deps) : callback;
}

export function useRef<T>(initial: T): RefObject<T> {
  return useRefSlot(initial);
}

export function useImperativeHandle<T>(ref: Ref<T>, create: () => T, deps?: Deps): void {
  useEffectSlot(
    "layout",
    () => {
      const value = create();
      if (ref instanceof Function) {
        ref(value);
        return () => {
          ref(null);
        };
      }
      if (!ref) return undefined;
      ref.current = value;
      return () => {
        ref.current = null;
      };
    },
    deps === undefined || deps === null ? undefined : [...deps, ref],
  );
}

export function useContext<T>(context: Context<T>): T {
  return readContext(context);
}

export function useSyncExternalStore<T>(subscribe: (notify: () => void) => () => void, getSnapshot: () => T): T {
  return useExternalSlot(subscribe, getSnapshot);
}

export function useId(): string {
  return useIdSlot();
}

export function useDebugValue(): void {}

export function startTransition(run: () => void): void {
  run();
}

export function useTransition(): [boolean, (run: () => void) => void] {
  return [false, startTransition];
}

export function useDeferredValue<T>(value: T, initialValue?: T): T {
  return useDeferredSlot(value, initialValue);
}

export function useEffectEvent<A extends unknown[], R>(handler: (...args: A) => R): (...args: A) => R {
  return useEventSlot(handler);
}

export function use<T>(usable: Context<T> | PromiseLike<T>): T {
  if ("$$typeof" in usable && usable.$$typeof === CONTEXT) return readContext(usable);
  throw new Error("use(promise) suspends, which the NSH hooks layer does not do: await the promise in an effect");
}

function toArray(children: Node): Node[] {
  const out: Node[] = [];
  const walk = (value: Node) => {
    if (value === null || value === undefined || value === true || value === false) return;
    if (Array.isArray(value)) value.forEach(walk);
    else out.push(value);
  };
  walk(children);
  return out;
}

export const Children = {
  toArray,
  map<T>(children: Node, fn: (child: Node, index: number) => T): T[] {
    return toArray(children).map(fn);
  },
  forEach(children: Node, fn: (child: Node, index: number) => void): void {
    toArray(children).forEach(fn);
  },
  count(children: Node): number {
    return toArray(children).length;
  },
  only(children: Node): Node {
    const all = toArray(children);
    if (all.length !== 1) throw new Error("React.Children.only expected to receive a single React element child.");
    return all[0];
  },
};

export { act };

export default {
  Activity,
  Profiler,
  Component,
  PureComponent,
  lazy,
  Fragment,
  StrictMode,
  Suspense,
  Children,
  version,
  act,
  createElement,
  cloneElement,
  isValidElement,
  createContext,
  createRef,
  forwardRef,
  memo,
  startTransition,
  use,
  useState,
  useReducer,
  useEffect,
  useLayoutEffect,
  useInsertionEffect,
  useMemo,
  useCallback,
  useRef,
  useImperativeHandle,
  useContext,
  useSyncExternalStore,
  useId,
  useDebugValue,
  useTransition,
  useDeferredValue,
  useEffectEvent,
};
