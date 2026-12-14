export type GlassPopupMotionState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  pace?: "standard" | "brief";
  interactive?: true;
  open?: true;
  content?: "long" | "rtl" | "empty";
};

export const glassPopupMotionStates: readonly GlassPopupMotionState[] = [
  { id: "glass-popup-motion-closed", width: 320, direction: "ltr", interactive: true },
  { id: "glass-popup-motion-brief", width: 320, direction: "ltr", pace: "brief", interactive: true, open: true },
  { id: "glass-popup-motion-narrow", width: 228, direction: "ltr", open: true, content: "long" },
  { id: "glass-popup-motion-rtl", width: 320, direction: "rtl", open: true, content: "rtl" },
  { id: "glass-popup-motion-empty", width: 320, direction: "ltr", open: true, content: "empty" },
];

export const GLASS_POPUP_TEXT = {
  title: "chat.promptHistorySearch.title",
  long: "chat.promptHistorySearch.searchPlaceholder",
  close: "dialog.common.actions.close",
  disabled: "dialog.common.actions.cancel",
} as const;

export const GLASS_POPUP_RTL_SAMPLE = "البحث في سجل المطالبات";
