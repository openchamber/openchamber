import type { ViewRef } from "nsh";

import { inPage } from "./seam";

const plain = new WeakSet<ViewRef>();

export const isPlain = (ref: ViewRef): boolean => plain.has(ref);

export function plainRef(take: (node: ViewRef) => void): (node: ViewRef) => void {
  if (!inPage()) return take;
  return (node) => {
    plain.add(node);
    take(node);
  };
}
