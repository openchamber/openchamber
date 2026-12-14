export type FileReviewedButtonState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    reviewed: boolean;
    compact?: boolean;
    rowTooltip?: boolean;
    className?: string;
    shortcut?: string;
  };
};

export const reviewShortcut = "Ctrl+Shift+R";
export const longReviewShortcut = "Ctrl+Alt+Shift+R, Ctrl+Alt+Shift+Enter";

export const fileReviewedButtonStates: readonly FileReviewedButtonState[] = [
  { id: "file-reviewed-button-base", width: 320, direction: "ltr", props: { reviewed: false } },
  { id: "file-reviewed-button-reviewed", width: 320, direction: "ltr", props: { reviewed: true, shortcut: reviewShortcut } },
  { id: "file-reviewed-button-compact", width: 320, direction: "ltr", props: { reviewed: false, compact: true } },
  { id: "file-reviewed-button-compact-reviewed", width: 320, direction: "ltr", props: { reviewed: true, compact: true } },
  { id: "file-reviewed-button-row", width: 320, direction: "ltr", props: { reviewed: false, compact: true, rowTooltip: true, shortcut: reviewShortcut } },
  { id: "file-reviewed-button-row-reviewed", width: 320, direction: "ltr", props: { reviewed: true, compact: true, rowTooltip: true } },
  { id: "file-reviewed-button-shortcut-long", width: 320, direction: "ltr", props: { reviewed: false, shortcut: longReviewShortcut } },
  { id: "file-reviewed-button-narrow", width: 100, direction: "ltr", props: { reviewed: false, className: "h-7" } },
  { id: "file-reviewed-button-rtl", width: 320, direction: "rtl", props: { reviewed: false, shortcut: reviewShortcut } },
];
