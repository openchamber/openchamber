import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { ActiveCapture } from '@/components/browser/webviewCapture';

export const useCancelCaptureOnVisibilityChange = (visible: boolean, captureRef: RefObject<ActiveCapture | null>) => {
  const committedVisibility = useRef(visible);
  useLayoutEffect(() => {
    if (committedVisibility.current === visible) return;
    committedVisibility.current = visible;
    const capture = captureRef.current;
    if (capture?.fixedViewport) {
      capture.controller.abort(new Error('The browser tab visibility changed during capture. Try browser.capture again.'));
    }
  }, [captureRef, visible]);
};

export const useBrowserCaptureViewport = <Viewport>(viewport: Viewport, captureRef: RefObject<ActiveCapture | null>) => {
  const committed = useRef(viewport);
  useLayoutEffect(() => {
    committed.current = viewport;
    return () => captureRef.current?.controller.abort();
  }, [captureRef, viewport]);
  return committed;
};
