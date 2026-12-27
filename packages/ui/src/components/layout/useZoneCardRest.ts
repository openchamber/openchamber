import { useOpenUntilSettled, useOpenWhenSettled } from '@/hooks/useOpenUntilSettled';
import type { ContextPanelMode } from '@/lib/surfaces/modes';
import type { ContextZone } from '@/lib/workspace/zones';
import { useZoneHostsStore } from './zoneHosts';
import { isZoneExposed } from './zoneInteractiveContext';

export const canSkipRendering = (): boolean => (
  typeof CSS === 'undefined' || typeof CSS.supports !== 'function' || CSS.supports('content-visibility', 'hidden')
);

export const useZoneCardRest = (zone: ContextZone, isOpen: boolean, isCenter: boolean, mode: ContextPanelMode | undefined) => {
  const contentHidden = !isZoneExposed(isOpen, useOpenWhenSettled(isOpen), mode);
  const contentShown = useOpenUntilSettled(isOpen);
  const holdsBrowserPage = useZoneHostsStore((state) => state.browserPagesZone === zone);
  const isClosedAtRest = !isOpen && !contentShown && !isCenter;
  const rendersClosed = holdsBrowserPage || isCenter || !canSkipRendering();
  return {
    contentShown,
    isClosedAtRest,
    skipsRendering: isClosedAtRest && !rendersClosed,
    panelInert: rendersClosed && (isOpen ? contentHidden : !contentShown),
    isShielded: isOpen ? contentHidden : contentShown,
  };
};
