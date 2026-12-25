export const composerFooterClasses = {
  desktop: {
    radius: "12px",
    footerPaddingClass: "px-2.5 py-1.5",
    footerGapClass: "gap-x-1.5 gap-y-0",
    footerIconButtonClass: "flex items-center justify-center text-foreground shrink-0 h-6 w-6 max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9",
    iconSizeClass: "h-4 w-4",
    sendIconSizeClass: "h-4 w-4",
    stopIconSizeClass: "h-4 w-4",
  },
  mobile: {
    radius: "20px",
    footerPaddingClass: "px-1.5 py-1.5",
    footerGapClass: "gap-x-1.5 gap-y-0",
    footerIconButtonClass: "flex items-center justify-center text-foreground shrink-0 h-9 w-9",
    iconSizeClass: "h-[18px] w-[18px]",
    sendIconSizeClass: "h-4 w-4",
    stopIconSizeClass: "h-4 w-4",
  },
};

export type ComposerFooterState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  isMobile: boolean;
  hasContent: boolean;
  canSend: boolean;
  canAbort: boolean;
  isBtw?: boolean;
  waitingForOpenCode?: boolean;
  parallelRunCount?: number;
};

export const composerFooterStates: readonly ComposerFooterState[] = [
  { id: "composer-footer-desktop", width: 640, direction: "ltr", isMobile: false, hasContent: false, canSend: false, canAbort: false },
  { id: "composer-footer-desktop-ready", width: 640, direction: "ltr", isMobile: false, hasContent: true, canSend: true, canAbort: false },
  { id: "composer-footer-busy", width: 640, direction: "ltr", isMobile: false, hasContent: false, canSend: false, canAbort: true },
  { id: "composer-footer-waiting", width: 640, direction: "ltr", isMobile: false, hasContent: true, canSend: true, canAbort: false, waitingForOpenCode: true },
  { id: "composer-footer-btw", width: 640, direction: "ltr", isMobile: false, hasContent: true, canSend: true, canAbort: false, isBtw: true },
  { id: "composer-footer-parallel", width: 640, direction: "ltr", isMobile: false, hasContent: true, canSend: true, canAbort: false, parallelRunCount: 3 },
  { id: "composer-footer-mobile", width: 390, direction: "ltr", isMobile: true, hasContent: true, canSend: true, canAbort: false, waitingForOpenCode: true },
  { id: "composer-footer-rtl", width: 640, direction: "rtl", isMobile: false, hasContent: true, canSend: true, canAbort: false },
];
