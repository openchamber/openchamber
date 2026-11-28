import { LAYOUT_ANIMATION_MS } from '@/lib/layoutAnimation';
import { useUIStore } from '@/stores/useUIStore';

export const useLayoutAnimationMs = (durationMs: number = LAYOUT_ANIMATION_MS): number => {
  const enabled = useUIStore((state) => state.layoutAnimations);
  return enabled ? durationMs : 0;
};
