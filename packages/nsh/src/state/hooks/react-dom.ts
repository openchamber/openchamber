import { ELEMENT, PORTAL_TYPE, type Element } from "./fiber";
import { flushSync } from "./roots";

export { flushSync };

export function createPortal(children: unknown, container: unknown, key?: string | null): Element {
  return { $$typeof: ELEMENT, type: PORTAL_TYPE, key: key ?? null, ref: null, props: { children, containerInfo: container } };
}

export default { flushSync, createPortal };
