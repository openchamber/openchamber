import { cleanup, computed, effect, signal, untracked, type Accessor } from "nsh";
import type { Context as ReactContext } from "react";

import { memo } from "../bind";
import { commit, Fiber, flushPassive, renderComponent, unmount, type Context, type Pass } from "./fiber";
import { inFlushSync } from "./roots";

export type ProvidedContext = { push(): void; pop(): void };

function isLayerContext<T>(context: ReactContext<T> | Context<T>): context is Context<T> {
  return "provided" in context && Array.isArray(context.provided);
}

export function provide<T>(context: ReactContext<T> | Context<T>, read: () => T): ProvidedContext {
  if (!isLayerContext(context)) throw new Error("This context was not made by the NSH hooks layer: check that nsh.json aliases react to src/state/hooks/react.ts");
  return {
    push: () => context.provided.push(read),
    pop: () => context.provided.pop(),
  };
}

const appContexts: ProvidedContext[] = [];

export function provideToEveryHook(context: ProvidedContext): void {
  if (!appContexts.includes(context)) appContexts.push(context);
}

const emptyPass = (): Pass => ({ rendered: [], removed: [], toggled: [] });

export function useHook<T>(call: () => T, contexts: readonly ProvidedContext[] = []): Accessor<T> {
  const root = new Fiber("root", null, null, {}, null, null);
  const fiber = new Fiber("component", null, null, {}, root, null);
  root.children = [fiber];
  const version = signal(0);
  let queued = false;
  root.request = () => {
    if (inFlushSync()) {
      version.update((count) => count + 1);
      return;
    }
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
    const provided = [...appContexts, ...contexts];
    for (const context of provided) context.push();
    try {
      renderComponent(fiber, () => {
        value = call();
        return null;
      }, {});
    } finally {
      for (const context of [...provided].reverse()) context.pop();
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
