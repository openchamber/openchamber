import { signal, untracked } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

const COLUMN_WIDTH = { default: 768, wider: 1024, full: Infinity };

const epoch = signal(0);
let shownWidth = 0;

export const chatPinEpoch = (): number => epoch();

export function noteChatWidth(width: number): void {
  shownWidth = width;
}

export function pinChatBeside(growth: number): void {
  const column = COLUMN_WIDTH[untracked(() => useUIStore.getState().chatWidth)];
  if (Math.min(shownWidth, shownWidth - growth) < column) epoch.update((count) => count + 1);
}
