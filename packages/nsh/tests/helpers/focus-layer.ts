type Node = { testID?: string | null; background?: string | null };

/** The fill that, painted over itself, gives this translucent one.
 * React tints a focused row twice: its highlight, then a gradient of the same colour. The test host does not report the gradient. */
export function oneLayer(twice: string | null | undefined): string {
  const alpha = Number.parseInt(twice?.slice(7) ?? "", 16);
  for (let single = 1; single < 255; single++) {
    if (Math.round((1 - (1 - single / 255) ** 2) * 255) === alpha) return `${twice?.slice(0, 7)}${single.toString(16).padStart(2, "0")}`;
  }
  throw new Error(`${twice} is not a translucent fill painted twice`);
}

/** The reference with the focused rows' second layer taken off. */
export function withoutFocusLayer<N extends Node>(reference: { nodes: readonly N[] }, ids: readonly string[]) {
  return { nodes: reference.nodes.map((node) => (node.testID && ids.includes(node.testID) ? { ...node, background: oneLayer(node.background) } : node)) };
}
