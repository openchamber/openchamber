import React from 'react';

import { isCapacitorApp } from '@/lib/platform';
import { onNextFrame } from '@/lib/timing/onNextFrame';

const SHELL_SELECTOR = '.oc-mobile-app-shell';

const isAndroidBrowser = (): boolean => /Android/i.test(globalThis.navigator?.userAgent ?? '');

const isStandaloneDisplayMode = (): boolean => (
  window.matchMedia?.('(display-mode: standalone)').matches === true
  || window.matchMedia?.('(display-mode: fullscreen)').matches === true
);

const isEditableElementFocused = (): boolean => {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return false;
  return active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable;
};

const isNativeKeyboardActive = (): boolean => {
  const root = document.documentElement;
  if (root.getAttribute('data-oc-mobile-keyboard-mode') !== 'native') return false;
  return root.classList.contains('oc-browser-keyboard-open') || isEditableElementFocused();
};

export function useAndroidBrowserViewportHeight(): void {
  React.useLayoutEffect(() => {
    if (isCapacitorApp() || isStandaloneDisplayMode() || !isAndroidBrowser()) {
      return;
    }
    const shell = document.querySelector<HTMLElement>(SHELL_SELECTOR);
    const vv = window.visualViewport;
    if (!shell || !vv) return;

    let current = shell.style.maxHeight;
    let cancelFrame: (() => void) | undefined;

    const setMaxHeight = (next: string) => {
      if (next === current) return;
      current = next;
      shell.style.maxHeight = next;
    };

    const apply = () => {
      if (isNativeKeyboardActive()) return;
      if (Number.isFinite(vv.scale) && vv.scale > 1.01) {
        setMaxHeight('');
        return;
      }
      const visibleBottom = Math.floor(Math.max(0, vv.offsetTop) + vv.height);
      if (!Number.isFinite(visibleBottom) || visibleBottom <= 0) return;
      setMaxHeight(`${visibleBottom}px`);
    };

    const scheduleApply = () => {
      apply();
      cancelFrame?.();
      cancelFrame = onNextFrame(() => {
        cancelFrame = undefined;
        apply();
      });
    };

    scheduleApply();
    vv.addEventListener('resize', apply);
    vv.addEventListener('scroll', apply);
    window.addEventListener('resize', apply);
    window.addEventListener('orientationchange', scheduleApply);
    window.addEventListener('pageshow', apply);
    document.addEventListener('visibilitychange', apply);
    document.addEventListener('focusout', scheduleApply);

    return () => {
      cancelFrame?.();
      vv.removeEventListener('resize', apply);
      vv.removeEventListener('scroll', apply);
      window.removeEventListener('resize', apply);
      window.removeEventListener('orientationchange', scheduleApply);
      window.removeEventListener('pageshow', apply);
      document.removeEventListener('visibilitychange', apply);
      document.removeEventListener('focusout', scheduleApply);
      shell.style.maxHeight = '';
    };
  }, []);
}
