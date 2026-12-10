import { ELEMENT, PORTAL_TYPE, type Element, type HostNode, type Node, type Props } from "./fiber";
import { flushSync } from "./roots";

export { flushSync };

export function createPortal(children: Node, container: HostNode, key?: string | null): Element {
  const props: Props & { containerInfo: HostNode } = { children, containerInfo: container };
  return { $$typeof: ELEMENT, type: PORTAL_TYPE, key: key ?? null, ref: null, props };
}

export default { flushSync, createPortal };
