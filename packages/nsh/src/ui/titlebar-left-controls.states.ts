export type TitlebarLeftControlsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  frameless: boolean;
  behaviorOnly?: boolean;
};

export const TITLEBAR_TOGGLE_SHORTCUT = "⌘B";
export const TITLEBAR_NEW_SESSION_SHORTCUT = "⌘N";

export const titlebarLeftControlsStates: readonly TitlebarLeftControlsState[] = [
  { id: "titlebar", width: 320, direction: "ltr", frameless: false },
  { id: "titlebar-narrow", width: 56, direction: "ltr", frameless: false },
  { id: "titlebar-rtl", width: 320, direction: "rtl", frameless: false },
  { id: "titlebar-frameless", width: 320, direction: "ltr", frameless: true, behaviorOnly: true },
];
