import React from 'react';

import { isAndroidBrowser, isCapacitorApp } from '@/lib/platform';

function viewportProbe(height: '100lvh' | '100svh') {
  const probe = document.createElement('div');
  probe.style.cssText = `position:fixed;top:0;visibility:hidden;pointer-events:none;height:${height};width:env(safe-area-max-inset-bottom, 0px)`;
  return probe;
}

export function useAndroidBrowserViewportHeight(): void {
  React.useLayoutEffect(() => {
    if (!isAndroidBrowser() || isCapacitorApp() || !globalThis.ResizeObserver) return;
    const shell = document.querySelector<HTMLElement>('.oc-mobile-app-shell');
    const viewport = window.visualViewport;
    const browser = window.matchMedia('(display-mode: browser)');
    if (!shell || !viewport || !browser.matches) return;
    const portrait = window.matchMedia('(orientation: portrait)');

    const large = viewportProbe('100lvh');
    const small = viewportProbe('100svh');
    document.body.append(large, small);
    const original = shell.style.maxHeight;
    const apply = () => {
      const { height, width: maxInset } = large.getBoundingClientRect();
      const { height: screenHeight, availHeight } = window.screen;
      // external: #9703 Chrome can count the split toolbar in every viewport and report 100lvh taller than the screen.
      const available = availHeight + maxInset;
      const oversized = browser.matches && portrait.matches && Math.abs(viewport.scale - 1) < 0.01
        && height > screenHeight && availHeight > 0 && maxInset > 0
        && available <= screenHeight && available > small.getBoundingClientRect().height;
      const next = oversized ? `calc(100dvh - ${height - available}px)` : original;
      if (shell.style.maxHeight !== next) shell.style.maxHeight = next;
    };

    const observer = new ResizeObserver(apply);
    observer.observe(large);
    observer.observe(small);
    apply();
    viewport.addEventListener('resize', apply);
    window.addEventListener('resize', apply);
    window.addEventListener('pageshow', apply);
    return () => {
      observer.disconnect();
      viewport.removeEventListener('resize', apply);
      window.removeEventListener('resize', apply);
      window.removeEventListener('pageshow', apply);
      large.remove();
      small.remove();
      shell.style.maxHeight = original;
    };
  }, []);
}
