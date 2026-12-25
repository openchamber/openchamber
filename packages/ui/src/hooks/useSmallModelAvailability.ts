import React from 'react';
import { selectSmallModelAvailability, selectTitleModelAvailability, useSmallModelStore, type SessionModelRef, type SmallModelAvailability } from '@/stores/useSmallModelStore';

const useAvailability = (
  select: typeof selectSmallModelAvailability,
  directory: string | null | undefined,
  active: boolean,
  model: SessionModelRef | null = null,
): SmallModelAvailability => {
  const availability = useSmallModelStore(
    React.useCallback((state) => select(state, directory, model), [directory, model, select]),
  );
  const ensureFresh = useSmallModelStore((state) => state.ensureFresh);
  React.useEffect(() => {
    if (!active) return;
    void ensureFresh(directory, model);
  }, [active, directory, ensureFresh, model]);
  return availability;
};

export function useSmallModelAvailability(directory: string | null | undefined, active = true): SmallModelAvailability {
  return useAvailability(selectSmallModelAvailability, directory, active);
}

export function useTitleModelAvailability(
  directory: string | null | undefined,
  model: SessionModelRef | null,
): SmallModelAvailability {
  return useAvailability(selectTitleModelAvailability, directory, model !== null, model);
}
