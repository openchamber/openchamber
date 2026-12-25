import { useUIStore } from "@/stores/useUIStore";
import type { ChatWidth } from "@/stores/ui/types";

import { rem } from "./root-size";

const chatWidth = () => useUIStore((state) => state.chatWidth);

export const inputColumnWidth = (width: ChatWidth = chatWidth()): number => rem(width === "default" ? 48 : 64);

export const chatColumnWidth = (width: ChatWidth = chatWidth()): number => (width === "full" ? Infinity : inputColumnWidth(width));

export const columnMaxWidth = (width: number): number | "100%" => (Number.isFinite(width) ? width : "100%");
