const needsLifecycle = (name: string) => (): never => {
  throw new Error(`React's ${name} has no reactive-function form in NSH: port the hook to the native lifecycle (packages/nsh/DOCUMENTATION.md, App state)`);
};

export function useMemo<T>(factory: () => T): T {
  return factory();
}

export function useCallback<T>(callback: T): T {
  return callback;
}

export function useDebugValue(): void {}

export const useEffect = needsLifecycle("useEffect");
export const useLayoutEffect = needsLifecycle("useLayoutEffect");
export const useInsertionEffect = needsLifecycle("useInsertionEffect");
export const useState = needsLifecycle("useState");
export const useReducer = needsLifecycle("useReducer");
export const useRef = needsLifecycle("useRef");
export const useContext = needsLifecycle("useContext");
export const useSyncExternalStore = needsLifecycle("useSyncExternalStore");
export const useId = needsLifecycle("useId");
export const useTransition = needsLifecycle("useTransition");
export const useDeferredValue = needsLifecycle("useDeferredValue");
export const useImperativeHandle = needsLifecycle("useImperativeHandle");
export function createContext<T>(defaultValue: T) {
  return { defaultValue };
}

export const createElement = needsLifecycle("createElement");
export const cloneElement = needsLifecycle("cloneElement");
export const Suspense = needsLifecycle("Suspense");

export function memo<T>(component: T): T {
  return component;
}

export function lazy<T>(_load: () => Promise<T>) {
  return needsLifecycle("lazy");
}

const ELEMENT_TYPES = [Symbol.for("react.transitional.element"), Symbol.for("react.element")];

type ElementLike = { $$typeof?: symbol } | null | undefined;

export function isValidElement(value: ElementLike): boolean {
  return ELEMENT_TYPES.some((type) => type === value?.$$typeof);
}

export default {
  useMemo,
  useCallback,
  useDebugValue,
  useEffect,
  useLayoutEffect,
  useInsertionEffect,
  useState,
  useReducer,
  useRef,
  useContext,
  useSyncExternalStore,
  useId,
  useTransition,
  useDeferredValue,
  useImperativeHandle,
  createContext,
  createElement,
  cloneElement,
  Suspense,
  memo,
  lazy,
  isValidElement,
};
