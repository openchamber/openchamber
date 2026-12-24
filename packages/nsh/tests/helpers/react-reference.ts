import { expectReactBox } from "./react-box";
import { expect } from "nsh/test";
import type { App } from "nsh/test";

type ReferenceNode = {
  testID: string;
  bounds: { x: number; y: number; width: number; height: number };
  background: string | null;
  effectiveOpacity: number;
  states?: Partial<Record<"hover" | "active", { background: string | null }>>;
};

export type ReferenceDump = { nodes: ReferenceNode[] };

/** Each reference node's height, fill and effective opacity against the NSH view of the same test id. */
export function expectReferenceBoxes(app: App, reference: ReferenceDump, skip: readonly string[] = []) {
  for (const node of reference.nodes) {
    if (skip.includes(node.testID)) continue;
    const layout = app.layout(`id:${node.testID}`);
    expectReactBox({ id: node.testID, height: layout?.height }, { id: node.testID, height: node.bounds.height });
    const style = app.viewStyle(`id:${node.testID}`);
    expectReactBox({ id: node.testID, fill: style?.backgroundColor ?? null }, { id: node.testID, fill: node.background });
    // An empty view has no frame here, while React reports an opaque box 0 px high. Neither app paints anything.
    if (!style && !layout?.height && node.bounds.height === 0) continue;
    expect({ id: node.testID, opacity: style?.effectiveOpacity }).toEqual({
      id: node.testID, opacity: Math.fround(node.effectiveOpacity),
    });
  }
}

/** The fill the React reference shows for a node while hovered or pressed. */
export function referenceState(reference: ReferenceDump, testID: string, state: "hover" | "active"): string | null {
  const node = reference.nodes.find((candidate) => candidate.testID === testID);
  return node?.states?.[state]?.background ?? null;
}
