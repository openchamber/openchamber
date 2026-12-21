import { create } from 'zustand';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { useUIStore } from '@/stores/useUIStore';

interface ThemeInstallRequest {
  url: string;
  isCurrent: () => boolean;
}

interface ThemeInstallRequestState {
  requests: ThemeInstallRequest[];
  take: () => string | null;
}

export const useThemeInstallRequestStore = create<ThemeInstallRequestState>((set, get) => ({
  requests: [],
  take: () => {
    const [first, ...rest] = get().requests;
    if (!first) return null;
    set({ requests: rest });
    return first.isCurrent() ? first.url : null;
  },
}));

export const requestThemeInstall = (url: string): void => {
  useThemeInstallRequestStore.setState((state) => ({ requests: [...state.requests, { url, isCurrent: captureRuntimeInstance() }] }));
  const ui = useUIStore.getState();
  ui.setSettingsPage('appearance');
  ui.setSettingsDialogOpen(true);
};
