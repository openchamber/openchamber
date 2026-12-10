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
  type Context,
  type Element,
  type Props,
} from "./fiber";
import { act } from "./roots";

type Deps = readonly unknown[] | undefined;
type SetState<S> = (action: S | ((previous: S) => S)) => void;

export const Fragment = FRAGMENT;
export const StrictMode = FRAGMENT;
export const Suspense = FRAGMENT;
export const version = "19.2.4-nsh";
export const Activity = ACTIVITY;
export const Profiler = PROFILER;

export class Component<P = Props, S = unknown> {
  static readonly isReactClass = true;
  props: P;
  state: S = undefined as S;
  context: unknown;
  updater?: { enqueue(partial: unknown, callback?: () => void): void; force(): void };

  constructor(props: P) {
    this.props = props;
  }

  setState(partial: Partial<S> | ((state: S, props: P) => Partial<S> | null) | null, callback?: () => void): void {
    this.updater?.enqueue(partial, callback);
  }

  forceUpdate(): void {
    this.updater?.force();
  }

  render(): unknown {
    return null;
  }
}

Object.defineProperty(Component.prototype, "isReactComponent", { value: {} });

export class PureComponent<P = Props, S = unknown> extends Component<P, S> {}

export function lazy<T>(load: () => Promise<{ default: T }>) {
  const lazy = { $$typeof: LAZY, status: "pending" as "pending" | "done" | "failed", value: undefined as unknown };
  load().then(
    (module) => {
      lazy.status = "done";
      lazy.value = module.default;
    },
    (error) => {
      lazy.status = "failed";
      lazy.value = error;
    },
  );
  return lazy;
}

export function createElement(type: unknown, config?: Record<string, unknown> | null, ...children: unknown[]): Element {
  const props: Props = {};
  let key: string | null = null;
  let ref: unknown = null;
  if (config) {
    for (const [name, value] of Object.entries(config)) {
      if (name === "key") key = value === undefined || value === null ? null : String(value);
      else if (name === "ref") ref = value;
      else props[name] = value;
    }
  }
  if (children.length === 1) props.children = children[0];
  else if (children.length > 1) props.children = children;
  const defaults = (type as { defaultProps?: Props } | null)?.defaultProps;
  if (defaults) for (const [name, value] of Object.entries(defaults)) if (props[name] === undefined) props[name] = value;
  return { $$typeof: ELEMENT, type, key, ref, props };
}

export function isValidElement(value: unknown): value is Element {
  return typeof value === "object" && value !== null && (value as Element).$$typeof === ELEMENT;
}

export function cloneElement(element: Element, config?: Record<string, unknown> | null, ...children: unknown[]): Element {
  const merged = createElement(element.type, { key: element.key, ref: element.ref, ...element.props, ...config }, ...children);
  if (children.length === 0) merged.props.children = config && "children" in config ? config.children : element.props.children;
  return merged;
}

export function createContext<T>(defaultValue: T): Context<T> {
  const context = { $$typeof: CONTEXT, defaultValue } as Context<T>;
  context.Provider = context;
  context.Consumer = { $$typeof: CONSUMER, _context: context };
  return context;
}

export function forwardRef<P, R>(render: (props: P, ref: R) => unknown) {
  return { $$typeof: FORWARD_REF, render };
}

export function memo<C>(type: C) {
  return { $$typeof: MEMO, type };
}

export function createRef<T>(): { current: T | null } {
  return { current: null };
}

export function useState<S>(initial: S | (() => S)): [S, SetState<S>] {
  return useStateSlot(initial) as [S, SetState<S>];
}

export function useReducer<S, A>(reducer: (state: S, action: A) => S, initialArg: S, init?: (arg: S) => S): [S, (action: A) => void] {
  return useReducerSlot(reducer as (state: unknown, action: unknown) => unknown, () => (init ? init(initialArg) : initialArg)) as [S, (action: A) => void];
}

export function useEffect(create: () => unknown, deps?: Deps): void {
  useEffectSlot("passive", create, deps);
}

export function useLayoutEffect(create: () => unknown, deps?: Deps): void {
  useEffectSlot("layout", create, deps);
}

export function useInsertionEffect(create: () => unknown, deps?: Deps): void {
  useEffectSlot("insertion", create, deps);
}

export function useMemo<T>(factory: () => T, deps: Deps): T {
  return currentFiber() ? useMemoSlot(factory, deps) : factory();
}

export function useCallback<T>(callback: T, deps: Deps): T {
  return currentFiber() ? useMemoSlot(() => callback, deps) : callback;
}

export function useRef<T>(initial: T): { current: T } {
  return useRefSlot(initial);
}

export function useImperativeHandle<T>(ref: unknown, create: () => T, deps?: Deps): void {
  useEffectSlot(
    "layout",
    () => {
      const value = create();
      if (typeof ref === "function") {
        ref(value);
        return () => ref(null);
      }
      if (ref && typeof ref === "object") {
        (ref as { current: unknown }).current = value;
        return () => {
          (ref as { current: unknown }).current = null;
        };
      }
      return undefined;
    },
    deps === undefined ? undefined : [...deps, ref],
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

export function useTransition(): [boolean, (run: () => void) => void] {
  return [false, startTransition];
}

export function useDeferredValue<T>(value: T, initialValue?: T): T {
  return useDeferredSlot(value, initialValue);
}

export function useEffectEvent<A extends unknown[], R>(handler: (...args: A) => R): (...args: A) => R {
  return useEventSlot(handler);
}

export function startTransition(run: () => void): void {
  run();
}

export function use<T>(usable: Context<T> | PromiseLike<T>): T {
  if (typeof usable === "object" && usable !== null && (usable as Context<T>).$$typeof === CONTEXT) return readContext(usable as Context<T>);
  throw new Error("use(promise) suspends, which the NSH hooks layer does not do: await the promise in an effect");
}

export const Children = {
  toArray(children: unknown): unknown[] {
    const out: unknown[] = [];
    const walk = (value: unknown) => {
      if (value === null || value === undefined || typeof value === "boolean") return;
      if (Array.isArray(value)) value.forEach(walk);
      else out.push(value);
    };
    walk(children);
    return out;
  },
  map<T>(children: unknown, fn: (child: unknown, index: number) => T): T[] {
    return Children.toArray(children).map(fn);
  },
  forEach(children: unknown, fn: (child: unknown, index: number) => void): void {
    Children.toArray(children).forEach(fn);
  },
  count(children: unknown): number {
    return Children.toArray(children).length;
  },
  only(children: unknown): unknown {
    const all = Children.toArray(children);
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
