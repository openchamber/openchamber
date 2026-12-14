import { View } from "nsh";
import type { ResizeEdge } from "nsh/desktop";

import { needsResizeEdges } from "../host/title-bar";

const EDGES = [
  ["top", "top-0 left-3 right-3 h-1.5"],
  ["bottom", "bottom-0 left-3 right-3 h-1.5"],
  ["left", "left-0 top-3 bottom-3 w-1.5"],
  ["right", "right-0 top-3 bottom-3 w-1.5"],
  ["topLeft", "top-0 left-0 size-3"],
  ["topRight", "top-0 right-0 size-3"],
  ["bottomLeft", "bottom-0 left-0 size-3"],
  ["bottomRight", "bottom-0 right-0 size-3"],
] as const satisfies readonly (readonly [ResizeEdge, string])[];

export function WindowResizeEdges() {
  return () => needsResizeEdges() ? (
    <>
      {EDGES.map(([edge, place]) => (
        <View accessibilityElementsHidden desktop={{ windowResize: edge }} class={`absolute z-50 ${place}`} />
      ))}
    </>
  ) : null;
}
