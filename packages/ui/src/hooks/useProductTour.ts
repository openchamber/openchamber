import React from 'react';
import { useOnDemandComponent } from '@/hooks/useOnDemandComponent';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { getSafeStorage } from '@/stores/utils/safeStorage';
import { REPLAY_TOUR, TOUR_SEEN } from '@/components/onboarding/tour';

const loadTour = () => import('@/components/onboarding/ProductTour').then((module) => module.ProductTour);

export function useProductTour() {
  const [requested, setRequested] = React.useState(false);
  const [automatic, setAutomatic] = React.useState(() => !getSafeStorage().getItem(TOUR_SEEN));
  const known = useEnterprisePolicyStore((s) => s.status === 'known');
  const skip = useEnterprisePolicyStore((s) => s.skipOnboarding);
  const projectsReady = useProjectsStore((s) => s.hasServerSnapshot && !s.serverSnapshotFailed);
  const existing = useProjectsStore((s) => s.projects.length > 0);
  const settings = useUIStore((s) => s.isSettingsDialogOpen);

  React.useEffect(() => {
    const replay = () => setRequested(true);
    window.addEventListener(REPLAY_TOUR, replay);
    return () => window.removeEventListener(REPLAY_TOUR, replay);
  }, []);

  const close = () => {
    setRequested(false);
    setAutomatic(false);
    getSafeStorage().setItem(TOUR_SEEN, '1');
  };
  React.useEffect(() => {
    if (automatic && known && !skip && projectsReady && existing) {
      getSafeStorage().setItem(TOUR_SEEN, '1');
      setAutomatic(false);
    }
  }, [automatic, known, skip, projectsReady, existing]);

  const needed = known && (requested || (automatic && !skip && projectsReady && !existing));
  const Tour = useOnDemandComponent(needed, loadTour, () => {
    setRequested(false);
    setAutomatic(false);
  });
  return { Tour: needed ? Tour : null, hidden: settings, close };
}
