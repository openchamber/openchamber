import { create } from 'zustand';

type DirectProxyExpiryState = {
  hostId: string | null;
  dismissedHostId: string | null;
  report: (hostId: string) => void;
  dismiss: () => void;
  clear: (hostId?: string) => void;
};

export const useDirectProxyExpiryStore = create<DirectProxyExpiryState>((set, get) => ({
  hostId: null,
  dismissedHostId: null,
  report: (hostId) => {
    const id = hostId.trim();
    if (!id || id === get().hostId || id === get().dismissedHostId) return;
    set({ hostId: id });
  },
  dismiss: () => set((state) => ({ hostId: null, dismissedHostId: state.hostId ?? state.dismissedHostId })),
  clear: (hostId) => set((state) => ({
    hostId: hostId === undefined || state.hostId === hostId ? null : state.hostId,
    dismissedHostId: hostId === undefined || state.dismissedHostId === hostId ? null : state.dismissedHostId,
  })),
}));

export const reportDirectProxyExpiry = (hostId: string): void => {
  useDirectProxyExpiryStore.getState().report(hostId);
};

export const clearDirectProxyExpiry = (hostId?: string): void => {
  useDirectProxyExpiryStore.getState().clear(hostId);
};
