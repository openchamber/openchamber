import { create } from 'zustand';
import { isDesktopShell, isWebRuntime } from '@/lib/desktop';
import { isCapacitorApp } from '@/lib/platform';
import { useUIStore } from '@/stores/useUIStore';
import { getSafeStorage } from '@/stores/utils/safeStorage';

const key = 'openchamber.sessionTabs.vertical';
const useOrientation = create<{ vertical: boolean }>(() => ({ vertical: getSafeStorage().getItem(key) === 'true' }));

function onChange(layout: 'off' | 'horizontal' | 'vertical') {
  if (layout !== 'off') {
    const vertical = layout === 'vertical';
    useOrientation.setState({ vertical });
    getSafeStorage().setItem(key, String(vertical));
  }
  useUIStore.getState().setSessionTabsEnabled(layout !== 'off');
}

export function useSessionTabLayout() {
  const enabled = useUIStore((state) => state.sessionTabsEnabled);
  const vertical = useOrientation((state) => state.vertical);
  const available = isDesktopShell() || (isWebRuntime() && !isCapacitorApp());
  const value = !enabled ? 'off' : vertical ? 'vertical' : 'horizontal';
  return { available, value, onChange } as const;
}
