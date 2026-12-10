import { cleanup, computed, effect, signal, untracked, type Accessor } from "nsh";

import { memo } from "../bind";
import { commit, Fiber, flushPassive, renderComponent, unmount, type Context, type Pass } from "./fiber";

export type ProvidedContext = { push(): void; pop(): void };

export function provide<T>(context: Context<T>, read: () => T): ProvidedContext {
  return {
    push: () => context.provided.push(read),
    pop: () => context.provided.pop(),
  };
}

const emptyPass = (): Pass => ({ rendered: [], removed: [], toggled: [] });

export function useHook<T>(call: () => T, contexts: readonly ProvidedContext[] = []): Accessor<T> {
  const root = new Fiber("root", null, null, {}, null, null);
  const fiber = new Fiber("component", null, null, {}, root, null);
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
    untracked(flushPassive);
    let value: T | undefined;
    for (const context of contexts) context.push();
    try {
      renderComponent(fiber, () => {
        value = call();
        return null;
      }, {});
    } finally {
      for (const context of contexts) context.pop();
    }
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
  return memo(() => {
    const { value } = rendered();
    // SAFETY: renderComponent runs the component at least once before it returns, and that run stores call()'s result, so value holds a T here.
    return value as T;
  });
}
