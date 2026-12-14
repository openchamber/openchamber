export type BackgroundWorkButtonState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  className?: string;
  binding?: string;
  shortcut?: string;
  focused?: boolean;
  disabled?: boolean;
};

const square = "h-6 w-6";

export const backgroundWorkButtonStates: readonly BackgroundWorkButtonState[] = [
  {
    id: "background-work-button-open",
    width: 440,
    direction: "ltr",
    className: square,
    binding: "ctrl+shift+pageup",
    shortcut: "Ctrl + Shift + Page Up",
    focused: true,
  },
  { id: "background-work-button-base", width: 440, direction: "ltr", className: `${square} -me-1.5` },
  { id: "background-work-button-narrow", width: 160, direction: "ltr", className: `${square} me-0.5` },
  { id: "background-work-button-rtl", width: 440, direction: "rtl", className: `${square} -me-1.5` },
  { id: "background-work-button-rtl-narrow", width: 160, direction: "rtl", className: `${square} -me-1.5` },
  {
    id: "background-work-button-unassigned",
    width: 440,
    direction: "ltr",
    className: square,
    binding: "__unassigned__",
    shortcut: "Unassigned",
  },
  { id: "background-work-button-intrinsic", width: 440, direction: "ltr" },
  { id: "background-work-button-disabled", width: 440, direction: "ltr", className: square, disabled: true },
];
