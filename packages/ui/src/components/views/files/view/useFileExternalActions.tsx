import React from 'react';
import { useFileReveal } from '@/hooks/useFileReveal';
import { traitsOf } from '@/lib/locations/traits';
import { useOpenInAppsStore } from '@/stores/useOpenInAppsStore';

import { type useFileScope } from './useFileScope';

export function useFileExternalActions({ scope }: {
  scope: Pick<ReturnType<typeof useFileScope>, 'root'>;
}) {
  const { root } = scope;
  const onThisComputer = !traitsOf(root).foreignDisk;
  const { canReveal, revealLabelKey, handleRevealPath } = useFileReveal(root);
  const initializeOpenInApps = useOpenInAppsStore((state) => state.initialize);
  React.useEffect(() => {
    initializeOpenInApps();
  }, [initializeOpenInApps]);
  return { canReveal, revealLabelKey, onThisComputer, handleRevealPath };
}
