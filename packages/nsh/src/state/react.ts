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
};
