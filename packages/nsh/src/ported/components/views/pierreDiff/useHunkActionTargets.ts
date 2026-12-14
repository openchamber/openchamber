import type { ViewRef } from "nsh";

import type { useHunkActionTargets as useWebHunkActionTargets } from "@/components/views/pierreDiff/useHunkActionTargets";
import type { PatchHunkAnchor } from "@/lib/diff/patchFileDiff";

import { useCallback, useState } from "../../../../state/hooks/react";

const emptyAnchors: readonly PatchHunkAnchor[] = [];

type FileDiffMetadata = NonNullable<ReturnType<typeof useWebHunkActionTargets>["hunkTargets"]["fileDiff"]>;
type HoveredLine = { annotationSide: keyof PatchHunkAnchor["span"]; lineNumber: number };
type VerticalBounds = { top: number; bottom: number };
type HunkTarget = { target: ViewRef; offset: number };
type HunkMeasurement = {
  index: number;
  target: ViewRef;
  markerTop: number;
  column?: VerticalBounds;
  lastLine?: VerticalBounds;
};
type HunkTargets = {
  fileDiff: FileDiffMetadata | undefined;
  anchors: readonly PatchHunkAnchor[];
  targets: ReadonlyMap<number, HunkTarget>;
};

function actionOffset({ markerTop, column, lastLine }: HunkMeasurement, capsuleHeight: number): number {
  if (!column) return 0;
  const centre = lastLine && lastLine.bottom > lastLine.top
    ? (lastLine.top + lastLine.bottom) / 2
    : markerTop - capsuleHeight / 2;
  const top = Math.max(column.top + 2, Math.min(centre - capsuleHeight / 2, column.bottom - capsuleHeight - 2));
  return top - markerTop;
}

export function useHunkActionTargets(hunkActions: { anchors: readonly PatchHunkAnchor[] } | undefined) {
  const hunkAnchors = hunkActions?.anchors ?? emptyAnchors;
  const [hoveredLine, setHoveredLine] = useState<HoveredLine | null>(null);
  const hoveredHunk = hoveredLine ? hunkAnchors.find(({ span }) => {
    const [first, last] = span[hoveredLine.annotationSide];
    return hoveredLine.lineNumber >= first && hoveredLine.lineNumber <= last;
  })?.index ?? null : null;
  const handleHunkLineEnter = useCallback(({ annotationSide, lineNumber }: HoveredLine) => {
    setHoveredLine({ annotationSide, lineNumber });
  }, [setHoveredLine]);
  const handleHunkLineLeave = useCallback(() => setHoveredLine(null), [setHoveredLine]);
  const [hunkTargets, setHunkTargets] = useState<HunkTargets>(() => ({
    fileDiff: undefined, anchors: emptyAnchors, targets: new Map(),
  }));

  const captureHunkTargets = useCallback((
    fileDiff: FileDiffMetadata | undefined,
    measurements: readonly HunkMeasurement[],
    capsuleHeight: number,
  ) => {
    const targets = new Map<number, HunkTarget>();
    for (const measurement of measurements) {
      targets.set(measurement.index, { target: measurement.target, offset: actionOffset(measurement, capsuleHeight) });
    }
    setHunkTargets((previous) => {
      if (previous.fileDiff === fileDiff && previous.anchors === hunkAnchors && previous.targets.size === targets.size
        && [...targets].every(([index, next]) => {
          const old = previous.targets.get(index);
          return old?.target === next.target && old.offset === next.offset;
        })) return previous;
      return { fileDiff, anchors: hunkAnchors, targets };
    });
  }, [hunkAnchors, setHunkTargets]);

  return { hunkAnchors, hoveredHunk, hunkTargets, handleHunkLineEnter, handleHunkLineLeave, captureHunkTargets };
}
