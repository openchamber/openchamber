import { HostRequestError, type GuestModelRef } from '@openchamber/sdk';
import { create } from 'zustand';

import { useConfigStore } from '@/stores/useConfigStore';

type GuestModelPickRequest = {
  guestId: string;
  directory: string | null;
  current: GuestModelRef | null;
  settle: (model: GuestModelRef | null) => void;
};

export type GuestModelPickFrame = {
  guestId: string;
  supported: () => boolean;
  holds: Map<string, () => void>;
};

const PICK_HOLD = '';

export const useGuestModelPickStore = create<{ request: GuestModelPickRequest | null }>(() => ({ request: null }));

export const requestGuestModelPick = (
  frame: GuestModelPickFrame | undefined,
  directory: string | null,
  current: GuestModelRef | null,
): Promise<GuestModelRef | null> => {
  if (!frame?.supported()) return Promise.reject(new HostRequestError('UNSUPPORTED', 'This frame cannot open the model picker.'));
  if (useGuestModelPickStore.getState().request) {
    return Promise.reject(new HostRequestError('HOST_REJECTED', 'A model picker is already open.'));
  }
  return new Promise((resolve) => {
    const request: GuestModelPickRequest = {
      guestId: frame.guestId,
      directory,
      current,
      settle: (model) => {
        if (useGuestModelPickStore.getState().request !== request) return;
        useGuestModelPickStore.setState({ request: null });
        frame.holds.delete(PICK_HOLD);
        resolve(model);
      },
    };
    frame.holds.set(PICK_HOLD, () => request.settle(null));
    if (directory) void useConfigStore.getState().loadProviders({ directory });
    useGuestModelPickStore.setState({ request });
  });
};
