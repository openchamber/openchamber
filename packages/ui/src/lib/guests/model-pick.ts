import { HostRequestError, type GuestModelRef } from '@openchamber/sdk';
import { create } from 'zustand';

import { selectCatalogLoadedForDirectory, useConfigStore } from '@/stores/useConfigStore';

type GuestModelPickRequest = {
  guestId: string;
  directory: string | null;
  current: GuestModelRef | null;
  settle: (model: GuestModelRef | null) => void;
};

export type GuestModelPickFrame = {
  guestId: string;
  supported: () => boolean;
  clicked: () => boolean;
  holds: Map<string, () => void>;
};

const PICK_HOLD = '';

export const useGuestModelPickStore = create<{ request: GuestModelPickRequest | null; loadFailed: boolean }>(() => ({ request: null, loadFailed: false }));

export const requestGuestModelPick = (
  frame: GuestModelPickFrame | undefined,
  directory: string | null,
  current: GuestModelRef | null,
): Promise<GuestModelRef | null> => {
  if (!frame?.supported()) return Promise.reject(new HostRequestError('UNSUPPORTED', 'This frame cannot open the model picker.'));
  if (!frame.clicked()) return Promise.reject(new HostRequestError('HOST_REJECTED', 'pickModel works only from a click in the frame.'));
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
    useGuestModelPickStore.setState({ request, loadFailed: false });
    if (!directory) return;
    void useConfigStore.getState().loadProviders({ directory }).then(() => {
      if (useGuestModelPickStore.getState().request !== request) return;
      useGuestModelPickStore.setState({ loadFailed: !selectCatalogLoadedForDirectory(useConfigStore.getState(), 'models', directory) });
    });
  });
};
