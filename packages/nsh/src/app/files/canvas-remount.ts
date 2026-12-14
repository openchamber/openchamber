import React from "react";

import type { useFileCanvasState } from "../../ui/use-file-canvas";

type CanvasState = ReturnType<typeof useFileCanvasState>;
type NonceUpdate = Parameters<CanvasState["setCanvasRemountNonce"]>[0];

export function createDeferredCanvasRemount(canvasState: CanvasState) {
  const pending: NonceUpdate[] = [];
  let requestCommit: (() => void) | null = null;

  const hookCanvasState: CanvasState = {
    get canvasRemountNonce() { return canvasState.canvasRemountNonce; },
    setCanvasRemountNonce: (next) => {
      pending.push(next);
      requestCommit?.();
    },
    canvasEditorRef: canvasState.canvasEditorRef,
    get canvasDirty() { return canvasState.canvasDirty; },
    setCanvasDirty: canvasState.setCanvasDirty,
    canvasDirtyRef: canvasState.canvasDirtyRef,
    binaryCanvasRef: canvasState.binaryCanvasRef,
    get canvasSaved() { return canvasState.canvasSaved; },
    setCanvasSaved: canvasState.setCanvasSaved,
    canvasWrapperRef: canvasState.canvasWrapperRef,
    canvasLastEditAtRef: canvasState.canvasLastEditAtRef,
  };

  const useCommittedRemounts = () => {
    const [, setCommits] = React.useState(0);
    requestCommit = () => setCommits((count) => count + 1);
    React.useEffect(() => {
      for (const next of pending.splice(0)) canvasState.setCanvasRemountNonce(next);
    });
  };

  return { hookCanvasState, useCommittedRemounts };
}
