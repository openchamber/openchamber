export type GuestAttachDialogState = { id: string; direction: "ltr" | "rtl"; guestId: string };

export const GUEST_ATTACH_DIALOG_STATE_PARAM = "state";

export const guestAttachDialogStates: readonly GuestAttachDialogState[] = [
  { id: "guest-attach-dialog-attach", direction: "ltr", guestId: "acme.tracker" },
  { id: "guest-attach-dialog-rtl", direction: "rtl", guestId: "acme.tracker" },
];
