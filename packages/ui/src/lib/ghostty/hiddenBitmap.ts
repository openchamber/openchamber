import { onNextFrame } from '@/lib/timing/onNextFrame';

export function observeTerminalViewport(
  mount: HTMLElement,
  canvas: HTMLCanvasElement,
  isVisible: () => boolean,
  fit: () => void,
) {
  const resize = new ResizeObserver(fit);
  resize.observe(mount);
  let disposed = false;
  let cancelCheck: (() => void) | null = null;
  const release = () => {
    if (!disposed && !isVisible() && canvas.width !== 0) canvas.width = 0;
  };
  const observer = globalThis.IntersectionObserver && new IntersectionObserver(([entry]) => {
    if (entry && entry.intersectionRect.width * entry.intersectionRect.height === 0) release();
  });
  observer?.observe(mount);
  const recheck = () => {
    observer?.unobserve(mount);
    observer?.observe(mount);
    if (cancelCheck) return;
    cancelCheck = onNextFrame(() => {
      cancelCheck = null;
      if (disposed || isVisible()) return;
      const transitions: Promise<Animation>[] = [];
      for (let host: HTMLElement | null = mount; host; host = host.parentElement) {
        for (const animation of host.getAnimations?.() ?? []) {
          if (animation instanceof CSSTransition) transitions.push(animation.finished);
        }
      }
      void Promise.allSettled(transitions).then(() => {
        if (mount.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) === false) release();
      });
    });
  };
  if (!isVisible()) recheck();
  return {
    recheck,
    disconnect() {
      disposed = true;
      cancelCheck?.();
      observer?.disconnect();
      resize.disconnect();
    },
  };
}
