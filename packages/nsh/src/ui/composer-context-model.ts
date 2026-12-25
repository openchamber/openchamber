import type { JSX } from "nsh";

import { dominantTextDirection } from "@/lib/i18n/textDirection";

import type { IconName } from "./icon";

export const QUOTE_BAR_CLASS = "border-s-3 border-primary/45 ps-2.5";

export const ROW_ACTION_CLASS =
  "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-interactive-hover hover:text-foreground";

export const SCREENSHOT_CHIP_CLASS =
  "mx-px h-[16px] max-w-full flex-row items-center gap-1 whitespace-nowrap rounded-md border border-edge bg-background/50 px-1.5 text-[12.25px] leading-none text-foreground cursor-pointer transition-colors hover:border-foreground/40";
export type RowView = {
  icon: IconName;
  iconClass?: string;
  title: string;
  snippet: string;
  quote: string;
  quoteContent?: JSX.Element;
  mono: boolean;
  comment: string;
  editable: boolean;
};
export const firstLine = (text: string): string => text.trim().split("\n")[0] ?? "";

export const textDirection = (text: string) => dominantTextDirection(text.match(/\p{L}/u)?.[0]);
export const isTextNode = (node: string | JSX.Element): node is string => node === String(node);
