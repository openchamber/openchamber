type GuestPopoverSheetState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  height: number;
  label: string;
  content: string;
  owner: "available" | "missing" | "blocked";
  open: boolean;
  hostAction: boolean;
};

const base: GuestPopoverSheetState = {
  id: "guest-popover-sheet-base",
  width: 1280,
  direction: "ltr",
  height: 144,
  label: "Extension preview",
  content: "Guest content",
  owner: "available",
  open: true,
  hostAction: true,
};

export const guestPopoverSheetStates: readonly GuestPopoverSheetState[] = [
  base,
  { ...base, id: "guest-popover-sheet-closed", open: false },
  { ...base, id: "guest-popover-sheet-empty", height: 0, content: "", hostAction: false },
  { ...base, id: "guest-popover-sheet-tall", height: 960, hostAction: false },
  { ...base, id: "guest-popover-sheet-missing-owner", owner: "missing" },
  { ...base, id: "guest-popover-sheet-blocked-owner", owner: "blocked" },
  {
    ...base, id: "guest-popover-sheet-narrow", width: 320, hostAction: false,
    label: "An extension preview with a title that wraps on a narrow screen",
    content: "This extension preview contains enough text to wrap onto more than one line on a narrow screen.",
  },
  {
    ...base, id: "guest-popover-sheet-rtl", direction: "rtl", hostAction: false,
    label: "معاينة الإضافة",
    content: "هذه معاينة لمحتوى الإضافة داخل اللوحة.",
  },
];

export function guestPopoverSheetState(id?: string | null): GuestPopoverSheetState {
  return guestPopoverSheetStates.find((state) => state.id === id) ?? base;
}
