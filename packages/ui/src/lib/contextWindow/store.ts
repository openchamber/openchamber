import { create } from 'zustand';

type ContextWindowState = {
  detached: boolean;
  detaching: boolean;
  followedDirectory: string | null;
};

export const useContextWindowStore = create<ContextWindowState>(() => ({
  detached: false,
  detaching: false,
  followedDirectory: null,
}));
