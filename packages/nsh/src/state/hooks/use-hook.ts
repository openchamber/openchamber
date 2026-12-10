import { cleanup, computed, effect, signal, untracked, type Accessor } from "nsh";

import { memo } from "../bind";
import { commit, Fiber, flushPassive, renderComponent, unmount, type Context, type Pass } from "./fiber";

export type HookContexts = ReadonlyArray<readonly [Context<never>, () => unknown]>;

const emptyPass = (): Pass => ({ rendered: [], removed: [], toggled: [] });

export function useHook<T>(call: () => T, contexts: HookContexts = []): Accessor<T> {
  const root = new Fiber("root", null, null, {}, null, null);
  root.contexts = new Map(contexts.map(([context, read]) => [context as Context<unknown>, read]));
  const fiber = new Fiber("component", () => call(), null, {}, root, null);
  root.children = [fiber];
  const version = signal(0);
  let queued = false;
  root.request = () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      version.update((count) => count + 1);
    });
  };
  const rendered = computed(() => {
    version();
    const value = renderComponent(fiber) as T;
    const pass = emptyPass();
    pass.rendered.push(fiber);
    return { value, pass };
  });
  effect(() => {
    const { pass } = rendered();
    untracked(() => commit(root, null, pass));
  });
  cleanup(() => {
    const pass = emptyPass();
    unmount(fiber, pass);
    commit(root, null, pass);
    flushPassive();
  });
  return memo(() => rendered().value);
}
