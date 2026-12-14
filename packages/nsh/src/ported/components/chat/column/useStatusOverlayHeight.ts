import React from "react";
import type { Bounds, ViewRef } from "nsh";

const STATUS_OVERLAY_RESERVED_HEIGHT = 40;
const STATUS_OVERLAY_GAP = 8;

/**
 * The composer's overlay reserves the status overlay's height plus 8 points, at least 40, as
 * React measures it with a ResizeObserver on the overlay's node. NSH reports a view's size through
 * `onLayout`: the status overlay passes `onStatusOverlayNode` as its `ref` and
 * `onStatusOverlayLayout` as its `onLayout`. NSH does not call a ref with null when the view
 * goes, so the overlay calls `onStatusOverlayNode(null)` from its cleanup; the height then drops
 * to 0, as React's ref callback does on unmount.
 */
export const useStatusOverlayHeight = () => {
  const [statusOverlayHeight, setStatusOverlayHeight] = React.useState(0);
  const composerOverlayHeight = Math.max(STATUS_OVERLAY_RESERVED_HEIGHT, statusOverlayHeight);
  const statusOverlayNodeRef = React.useRef<ViewRef | null>(null);
  const applyHeight = React.useCallback((boxHeight: number) => {
    const height = boxHeight + STATUS_OVERLAY_GAP;
    setStatusOverlayHeight((prev) => (Math.abs(prev - height) < 1 ? prev : height));
  }, []);
  const onStatusOverlayNode = React.useCallback((node: ViewRef | null) => {
    statusOverlayNodeRef.current = node;
    if (!node) {
      setStatusOverlayHeight(0);
      return;
    }
    // React measures once when the node attaches; a layout that already happened reports nothing new.
    void node.measure().then((measured) => {
      if (statusOverlayNodeRef.current !== node || !measured) return;
      applyHeight(measured.bounds.size.height);
    });
  }, [applyHeight]);
  const onStatusOverlayLayout = React.useCallback(({ bounds }: { bounds: Bounds }) => {
    if (!statusOverlayNodeRef.current) return;
    applyHeight(bounds.size.height);
  }, [applyHeight]);
  React.useEffect(() => () => {
    statusOverlayNodeRef.current = null;
  }, []);

  return { composerOverlayHeight, onStatusOverlayNode, onStatusOverlayLayout };
};
