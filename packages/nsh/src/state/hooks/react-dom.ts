import { ELEMENT, PORTAL_TYPE, type Element, type HostNode, type Node, type Props } from "./fiber";
import { flushSync } from "./roots";

export { flushSync };

/** React 18 batches every update itself; this is the identity it keeps for libraries that still call it (@dnd-kit). */
export function unstable_batchedUpdates<A, R>(fn: (a: A) => R, a: A): R;
export function unstable_batchedUpdates<R>(fn: () => R): R;
export function unstable_batchedUpdates(fn: (a?: unknown) => unknown, a?: unknown): unknown {
  return fn(a);
}

export function createPortal(children: Node, container: HostNode, key?: string | null): Element {
  const props: Props & { containerInfo: HostNode } = { children, containerInfo: container };
  return { $$typeof: ELEMENT, type: PORTAL_TYPE, key: key ?? null, ref: null, props };
}

export default { flushSync, createPortal, unstable_batchedUpdates };
