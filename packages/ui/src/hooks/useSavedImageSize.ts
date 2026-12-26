import React from 'react';
import { z } from 'zod';
import { createMeasured } from '@/lib/measuredHeights';

export type ImageSize = { width: number; height: number };

const imageSizes = createMeasured<ImageSize>('openchamber.image-sizes.v1', z.object({ width: z.number().positive(), height: z.number().positive() }));

export function useSavedImageSize(key: string | null, failed: boolean) {
  const size = React.useMemo(() => key === null ? undefined : imageSizes.get(key), [key]);
  React.useEffect(() => {
    if (failed && key !== null) imageSizes.forget(key);
  }, [failed, key]);
  return { size: failed ? undefined : size, save: (next: ImageSize) => { if (key !== null) imageSizes.set(key, next); } };
}
