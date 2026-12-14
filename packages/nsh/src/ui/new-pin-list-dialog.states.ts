export type NewPinListDialogState = {
  id: string;
  width: number;
  height: number;
  locale?: "ar";
  sheet?: boolean;
  closed?: boolean;
  atCapacity?: boolean;
};

export const newPinListDialogStates: readonly NewPinListDialogState[] = [
  { id: "new-pin-list-dialog-empty", width: 1280, height: 800 },
  { id: "new-pin-list-dialog-closed", width: 1280, height: 800, closed: true },
  { id: "new-pin-list-dialog-at-capacity", width: 1280, height: 800, atCapacity: true },
  { id: "new-pin-list-dialog-narrow", width: 320, height: 640 },
  { id: "new-pin-list-dialog-rtl", width: 1280, height: 800, locale: "ar" },
  { id: "new-pin-list-dialog-sheet", width: 390, height: 800, sheet: true },
];

export function newPinListDialogState(id: string | null | undefined): NewPinListDialogState {
  return newPinListDialogStates.find((state) => state.id === id)
    ?? { id: "new-pin-list-dialog-empty", width: 1280, height: 800 };
}
