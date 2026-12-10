import { createStore, type Mutate, type StateCreator, type StoreApi, type StoreMutatorIdentifier } from "zustand/vanilla";

import { track } from "./bind";
import { currentFiber, useExternalSlot } from "./hooks/fiber";

export * from "zustand/vanilla";

type ExtractState<S> = S extends { getState: () => infer T } ? T : never;

type ReadonlyStoreApi<T> = Pick<StoreApi<T>, "getState" | "getInitialState" | "subscribe">;

export type UseBoundStore<S extends ReadonlyStoreApi<unknown>> = {
  (): ExtractState<S>;
  <U>(selector: (state: ExtractState<S>) => U): U;
} & S;

type Create = {
  <T, Mos extends [StoreMutatorIdentifier, unknown][] = []>(initializer: StateCreator<T, [], Mos>): UseBoundStore<Mutate<StoreApi<T>, Mos>>;
  <T>(): <Mos extends [StoreMutatorIdentifier, unknown][] = []>(initializer: StateCreator<T, [], Mos>) => UseBoundStore<Mutate<StoreApi<T>, Mos>>;
};

export function useStore<S extends ReadonlyStoreApi<unknown>>(api: S): ExtractState<S>;
export function useStore<S extends ReadonlyStoreApi<unknown>, U>(api: S, selector: (state: ExtractState<S>) => U): U;
export function useStore<T, U>(api: ReadonlyStoreApi<T>, selector?: (state: T) => U): T | U {
  if (currentFiber()) return useExternalSlot(api.subscribe, () => (selector ? selector(api.getState()) : api.getState()));
  const state = track(api);
  return selector ? selector(state) : state;
}

const createImpl = <T>(createState: StateCreator<T, [], []>) => {
  const api = createStore(createState);
  const useBoundStore = <U>(selector?: (state: T) => U) => (selector ? useStore(api, selector) : useStore(api));
  return Object.assign(useBoundStore, api);
};

// SAFETY: as in Zustand's own `create`, the curried form returns `createImpl` itself, and `createImpl` returns the bound hook with the store API assigned onto it, which is the shape `Create` names.
const curriedCreate = (<T>(createState?: StateCreator<T, [], []>) => (createState ? createImpl(createState) : createImpl)) as Create;

export { curriedCreate as create };
