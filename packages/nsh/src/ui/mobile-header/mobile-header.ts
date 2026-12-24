import { platform } from "nsh";

export const MOBILE_HEADER_HEIGHT = 56;

export const MOBILE_HEADER_CLASS = "h-14 shrink-0 flex-row items-center gap-2 px-2";

export const MOBILE_HEADER_BUTTON_CLASS =
  "relative size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground pointer-fine:hover:bg-interactive-hover pointer-fine:hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:bg-interactive-hover";

export const MOBILE_HEADER_TITLE_CLASS = "text-[13.5px] leading-[20px] font-medium text-foreground max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

/** The top padding a full-window `Dialog` from nsh/base gives its content for the
 * status bar. Android's modal host already lays the dialog out below the status bar,
 * so padding it by the safe-area top again would drop the header by a second bar;
 * iOS and the web draw the dialog under the bar and keep the inset. */
export const fullWindowDialogTopInset = (top: number): number => (platform.os === "android" ? 0 : top);
