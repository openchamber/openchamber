import { create } from 'zustand';

export const useConnectionRecoveryStore = create<{ reached: boolean; actionsUnavailable: boolean }>()(() => ({ reached: false, actionsUnavailable: false }));
const useNoticeHost = create<{ node: HTMLElement | null }>()(() => ({ node: null }));

export const useConnectionNoticeHost = () => useNoticeHost((state) => state.node);

export const registerConnectionNoticeHost = (node: HTMLElement | null) => {
  if (!node) return;
  useNoticeHost.setState({ node });
  return () => {
    if (useNoticeHost.getState().node === node) useNoticeHost.setState({ node: null });
  };
};

export const useReachedCurrentServer = () => useConnectionRecoveryStore((state) => state.reached);
export const hasReachedCurrentServer = () => useConnectionRecoveryStore.getState().reached;
export const isChatActionUnavailable = () => useConnectionRecoveryStore.getState().actionsUnavailable;
export const useChatActionUnavailable = () => useConnectionRecoveryStore((state) => state.actionsUnavailable);
