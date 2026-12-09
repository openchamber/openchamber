import { useUIStore } from '@/stores/useUIStore';

export const useSidebarWorkSettings = () => ({
  sessionWorkEnabled: useUIStore((state) => state.sessionWorkEnabled),
  doneHintEnabled: useUIStore((state) => state.sessionDoneHintEnabled),
});
