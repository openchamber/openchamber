import type { PageCapture } from '@/lib/browser/annotationSession';
import { invokeDesktopCommand } from '@/lib/desktopNative';
import { isMacOS } from '@/lib/utils';
import { isStageShown } from './useWebviewFocusGuard';

const CAPTURE_FRAME_WAIT_MAX_MS = 1_000;
const CAPTURE_FRAME_TIMER_LATE_MS = 250;

// external: https://wayland.freedesktop.org/docs/html/apa.html#protocol-spec-wl_surface-request-frame A compositor may withhold frame callbacks for an invisible surface.
export const waitForTwoFrames = (signal?: AbortSignal): Promise<boolean> => new Promise((resolve) => {
  if (signal?.aborted) {
    resolve(false);
    return;
  }
  let frames = 0;
  let framesAtArm = 0;
  let due = 0;
  let frame: number;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const finish = (drawn: boolean) => {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
    resolve(drawn);
  };
  const abort = () => finish(false);
  const onFrame = () => {
    frames += 1;
    if (frames >= 2) finish(true);
    else frame = requestAnimationFrame(onFrame);
  };
  const arm = () => {
    framesAtArm = frames;
    due = performance.now() + CAPTURE_FRAME_WAIT_MAX_MS;
    timer = setTimeout(check, CAPTURE_FRAME_WAIT_MAX_MS);
  };
  const check = () => {
    if (frames > framesAtArm || performance.now() - due > CAPTURE_FRAME_TIMER_LATE_MS) arm();
    else finish(false);
  };
  frame = requestAnimationFrame(onFrame);
  signal?.addEventListener('abort', abort, { once: true });
  arm();
});

export const revealStage = (stage: HTMLElement | null, purpose: 'capture' | 'input'): (() => void) => {
  if (!stage || isStageShown(stage)) return () => {};
  const rect = stage.getBoundingClientRect();
  const previousStyle = stage.style.cssText;
  Object.assign(stage.style, {
    position: 'fixed',
    top: `${Math.max(0, Math.min(rect.top, window.innerHeight - rect.height))}px`,
    left: `${Math.max(0, Math.min(rect.left, window.innerWidth - rect.width))}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    visibility: 'visible',
    opacity: '0',
    ...(purpose === 'input' ? { pointerEvents: 'auto', zIndex: '-1' } : { pointerEvents: 'none' }),
  });
  return () => { stage.style.cssText = previousStyle; };
};

export const PREVIEW_TRANSFORM = 'var(--browser-preview-transform)';
const CAPTURE_TRANSFORM = '--browser-capture-transform';
export const GUEST_TRANSFORM = `var(${CAPTURE_TRANSFORM}, ${PREVIEW_TRANSFORM})`;

export type ActiveCapture = { controller: AbortController; fixedViewport: boolean };

export const captureWebview = async (webview: WebviewElement | null, fullViewport = false): Promise<PageCapture | null> => {
  if (!webview?.isConnected) return null;
  const webContentsId = webview.getWebContentsId();
  if (!Number.isFinite(webContentsId)) return null;
  const args = fullViewport ? { webContentsId, fullViewport } : { webContentsId };
  return await invokeDesktopCommand<PageCapture>('desktop_browser_capture_page', args);
};

export const captureAgentWebview = async ({ webview, fixedViewport, showPreview, signal, prepareStage, waitForFrames, waitForQuiet }: {
  webview: WebviewElement;
  fixedViewport: boolean;
  showPreview: boolean;
  signal: AbortSignal;
  prepareStage: () => () => void;
  waitForFrames: () => Promise<boolean>;
  waitForQuiet: () => Promise<void>;
}): Promise<PageCapture> => {
  signal.throwIfAborted();
  const unscale = fixedViewport && isMacOS();
  const restoreStage = prepareStage();
  const drawingError = 'The OpenChamber window is not being drawn (minimized, on a workspace or tab that is not shown, or the screen is locked or off), so nothing can be captured. browser.snapshot still reads the page.';
  let cover: HTMLImageElement | undefined;
  let prepared = false;
  const restore = () => {
    if (prepared) {
      webview.style.removeProperty(CAPTURE_TRANSFORM);
      webview.style.removeProperty('opacity');
      webview.style.removeProperty('pointer-events');
    }
    cover?.remove();
    cover?.removeAttribute('src');
    restoreStage();
  };
  signal.addEventListener('abort', restore, { once: true });
  const requireFrame = async () => {
    const drawn = await waitForFrames();
    signal.throwIfAborted();
    if (!drawn) throw new Error(drawingError);
  };
  try {
    await requireFrame();
    await waitForQuiet();
    signal.throwIfAborted();
    if (unscale) {
      if (showPreview) {
        const frame = await webview.capturePage();
        signal.throwIfAborted();
        cover = webview.ownerDocument.createElement('img');
        cover.alt = '';
        cover.draggable = false;
        Object.assign(cover.style, {
          position: 'absolute',
          inset: '0',
          width: '100%',
          height: '100%',
          maxWidth: 'none',
          pointerEvents: 'none',
          boxShadow: webview.style.boxShadow,
          transform: PREVIEW_TRANSFORM,
        });
        cover.src = frame.toDataURL();
        await cover.decode();
        signal.throwIfAborted();
        webview.after(cover);
      }
      prepared = true;
      webview.style.opacity = '0';
      webview.style.pointerEvents = 'none';
      webview.style.setProperty(CAPTURE_TRANSFORM, 'none');
      await requireFrame();
    }
    signal.throwIfAborted();
    const capture = await captureWebview(webview, unscale);
    signal.throwIfAborted();
    if (!capture) throw new Error('The page could not be captured');
    return capture;
  } finally {
    try {
      if (prepared && cover && !signal.aborted) {
        webview.style.removeProperty(CAPTURE_TRANSFORM);
        await waitForFrames();
        signal.throwIfAborted();
      }
    } finally {
      signal.removeEventListener('abort', restore);
      if (!signal.aborted) restore();
    }
  }
};
