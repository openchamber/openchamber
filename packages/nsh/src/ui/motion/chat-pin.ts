import { signal, untracked } from "nsh";

import { useUIStore } from "@/stores/useUIStore";
import { chatColumnWidth } from "../chat-column-width";
import { noteChatWidth as noteWidth } from "./chat-width";

const epoch = signal(0);
let shownWidth = 0;

export const chatPinEpoch = (): number => epoch();

export function noteChatWidth(width: number): void {
  shownWidth = width;
  noteWidth(width);
}

export function pinChatBeside(growth: number): void {
  const column = untracked(() => chatColumnWidth(useUIStore.getState().chatWidth));
  if (Math.min(shownWidth, shownWidth - growth) < column) epoch.update((count) => count + 1);
}
