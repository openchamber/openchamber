export function noDom(name: string): never {
  throw new Error(`${name}: NSH has no DOM; a packages/ui path that builds or measures DOM nodes is hand work there`);
}
export const hostNodes = new WeakSet<object>();
export const hostElements = new WeakSet<object>();
export function asNode<Value extends object>(node: Value): Value {
  hostNodes.add(node);
  return node;
}

export function asElement<Value extends object>(node: Value): Value {
  hostElements.add(node);
  return asNode(node);
}
