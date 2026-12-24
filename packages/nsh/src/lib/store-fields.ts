import { select, type ReadableStore } from "../state/bind";

export function storeFields<T extends object, K extends keyof T>(store: ReadableStore<T>, keys: readonly K[]): Readonly<Pick<T, K>> {
  const fields = {};
  for (const key of keys) Object.defineProperty(fields, key, { enumerable: true, get: select(store, (state) => state[key]) });
  // SAFETY: the loop defines a getter of the store's own type for every key of K, which is all Pick<T, K> names.
  return fields as Readonly<Pick<T, K>>;
}
