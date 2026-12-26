import React from 'react';

import { PauseClock } from '@/components/ui/pause-clock';
import { afterDelay } from '@/lib/timing/afterDelay';
import { cn } from '@/lib/utils';
import { guestPaneVisibility } from './guestPaneVisibility';
import { ZoneInteractiveContext } from './zoneInteractiveContext';

export const FileEditorSlotPane: React.FC<{ shown: boolean; interactive: boolean; children: React.ReactNode }> = ({ shown, interactive, children }) => {
  const ref = React.useRef<HTMLDivElement | null>(null);
  const { className, inert } = guestPaneVisibility(shown);

  // external: Chromium lets a cross-origin frame that became inert keep the keyboard, and take it back with its own focus().
  React.useLayoutEffect(() => {
    if (shown) return;
    const isInside = (element: Element | null) => ref.current?.contains(element) ?? false;
    let outside: Element | null = isInside(document.activeElement) ? null : document.activeElement;
    const remember = () => {
      if (!isInside(document.activeElement)) outside = document.activeElement;
    };
    const release = () => {
      const focused = document.activeElement;
      if (!(focused instanceof HTMLElement) || !isInside(focused)) return;
      focused.blur();
      if (outside instanceof HTMLElement && outside.isConnected) outside.focus({ preventScroll: true });
    };
    // The frame holds the keyboard only once the window's own blur is over.
    let cancelRelease = () => {};
    const releaseAfterBlur = () => {
      cancelRelease();
      cancelRelease = afterDelay(0, release);
    };
    release();
    document.addEventListener('focusin', remember);
    window.addEventListener('blur', releaseAfterBlur);
    return () => {
      cancelRelease();
      document.removeEventListener('focusin', remember);
      window.removeEventListener('blur', releaseAfterBlur);
    };
  }, [shown]);

  return (
    <div ref={ref} className={cn('absolute inset-0', className)} inert={inert} aria-hidden={!shown || undefined}>
      <ZoneInteractiveContext.Provider value={shown && interactive}>
        <PauseClock paused={!shown}>
          <React.Suspense fallback={null}>{children}</React.Suspense>
        </PauseClock>
      </ZoneInteractiveContext.Provider>
    </div>
  );
};
