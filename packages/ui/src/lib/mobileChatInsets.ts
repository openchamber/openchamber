import { create } from 'zustand';
import type { LayoutDirection } from '@/lib/i18n/runtime';

type MobileChatInsets = { left: number; right: number };

export const useMobileChatInsets = create<MobileChatInsets>(() => ({ left: 0, right: 0 }));

export const chatInsetsOfPanels = (sidebarWidth: number, workspaceWidth: number, direction: LayoutDirection): MobileChatInsets => (
  direction === 'rtl'
    ? { left: workspaceWidth, right: sidebarWidth }
    : { left: sidebarWidth, right: workspaceWidth }
);
