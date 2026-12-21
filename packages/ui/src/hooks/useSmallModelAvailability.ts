import React from 'react';
import { selectSmallModelAvailability, selectTitleModelAvailability, useSmallModelStore, type SmallModelAvailability } from '@/stores/useSmallModelStore';

const useAvailability = (
  select: typeof selectSmallModelAvailability,
  directory: string | null | undefined,
  active: boolean,
): SmallModelAvailability => {
  const availability = useSmallModelStore(
    React.useCallback((state) => select(state, directory), [directory, select]),
  );
  const ensureFresh = useSmallModelStore((state) => state.ensureFresh);
  React.useEffect(() => {
    if (!active) return;
    void ensureFresh(directory);
  }, [active, directory, ensureFresh]);
  return availability;
};

export function useSmallModelAvailability(directory: string | null | undefined, active = true): SmallModelAvailability {
  return useAvailability(selectSmallModelAvailability, directory, active);
}

export function useTitleModelAvailability(directory: string | null | undefined, active = true): SmallModelAvailability {
  return useAvailability(selectTitleModelAvailability, directory, active);
}
