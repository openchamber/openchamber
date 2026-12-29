import { useIsGuestTabInScope } from '@/hooks/useGuestSurfaces';
import { useContextWindowStore } from '@/lib/contextWindow/store';
import { sidebarPanelGuest } from '@/lib/guests/surfaces';
import { useUIStore } from '@/stores/useUIStore';

export const useVisibleSidebarExtension = (directory: string) => {
  const detached = useContextWindowStore((state) => state.detached);
  const placement = useUIStore((state) => (
    state.sidebarExtension?.directory === directory ? state.sidebarExtension : null
  ));
  const inScope = useIsGuestTabInScope();
  return !detached && placement && inScope(placement.tab) && sidebarPanelGuest(placement.tab.mode, placement.tab.targetDirectory)
    ? placement : null;
};
