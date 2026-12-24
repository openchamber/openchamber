import { expectReactBox } from "./react-box";
import type { App } from "nsh/test";

export type ReferenceNode = {
  testID: string;
  bounds: { x: number; y: number; width: number; height: number };
  background: string | null;
  opacity?: number;
  effectiveOpacity?: number;
  states?: { hover?: { background: string | null } };
};

export type ReferenceDump = { nodes: ReferenceNode[] };

export function expectHeightsAndFills(app: App, reference: ReferenceDump, ids?: string[]) {
  for (const node of reference.nodes) {
    if (ids && !ids.includes(node.testID)) continue;
    const layout = app.layout(`id:${node.testID}`);
    // A part squeezed to nothing has no frame here, while React still reports the height of its line. Neither app paints it.
    if (!layout && node.bounds.width * node.bounds.height === 0) continue;
    expectReactBox({ id: node.testID, height: layout?.height }, { id: node.testID, height: node.bounds.height });
    const style = app.viewStyle(`id:${node.testID}`);
    expectReactBox({ id: node.testID, fill: style?.backgroundColor ?? null }, { id: node.testID, fill: node.background });
  }
}

export async function expectHoverFill(app: App, reference: ReferenceDump, id: string) {
  const node = reference.nodes.find((candidate) => candidate.testID === id);
  await app.hover(`id:${id}`);
  expectReactBox({ id, hover: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
    id,
    hover: node?.states?.hover?.background ?? null,
  });
}
