import { create } from 'zustand';

import { subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';

export type GuestBlockPopoverTarget = {
  guestId: string;
  block: { name: string; entry: string; height?: number };
  args: Record<string, string>;
  anchor: HTMLElement;
  chat: { sessionId: string | null; directory: string | null; columnId: string | null };
  link?: { url: string; open: () => void };
};

type GuestBlockPopoverState = {
  request: (GuestBlockPopoverTarget & { key: number }) | null;
  open: (target: GuestBlockPopoverTarget) => void;
  close: (key?: number) => void;
};

let nextKey = 1;

export const useGuestBlockPopoverStore = create<GuestBlockPopoverState>((set, get) => ({
  request: null,
  open: (target) => {
    const key = nextKey;
    nextKey += 1;
    set({ request: { ...target, key } });
  },
  close: (key) => {
    const current = get().request;
    if (!current || (key !== undefined && current.key !== key)) return;
    set({ request: null });
  },
}));

subscribeRuntimeEndpointWillChange(({ runtimeKey, previousRuntimeKey }) => {
  if (runtimeKey !== previousRuntimeKey) useGuestBlockPopoverStore.getState().close();
});
