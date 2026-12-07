import type { AccountLink } from '@openchamber/account-core';
import { create } from 'zustand';

type AccountLinkState = { link: AccountLink | null; put: (link: AccountLink) => void; take: () => AccountLink | null };

export const useAccountLinkStore = create<AccountLinkState>((set, get) => ({
  link: null,
  put: (link) => set({ link }),
  take: () => {
    const link = get().link;
    if (link) set({ link: null });
    return link;
  },
}));
