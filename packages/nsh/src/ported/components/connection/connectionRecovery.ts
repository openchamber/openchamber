import type { JSX } from "nsh";
import { create } from "zustand";

export {
  hasReachedCurrentServer,
  isChatActionUnavailable,
  useChatActionUnavailable,
  useConnectionRecoveryStore,
  useReachedCurrentServer,
} from "@/components/connection/connectionRecovery";

export type ConnectionNoticeHost = (notice: JSX.Element | null) => void;
type Registration = { host: ConnectionNoticeHost };
const useNoticeHost = create<{ registration: Registration | null }>(() => ({ registration: null }));

export const useConnectionNoticeHost = () => useNoticeHost((state) => state.registration?.host ?? null);

export const registerConnectionNoticeHost = (host: ConnectionNoticeHost | null) => {
  if (!host) return;
  const registration = { host };
  useNoticeHost.setState({ registration });
  return () => {
    if (useNoticeHost.getState().registration === registration) useNoticeHost.setState({ registration: null });
  };
};
