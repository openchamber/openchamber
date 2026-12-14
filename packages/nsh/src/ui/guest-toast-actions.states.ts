type CopyOutcome = "success" | "pending" | "retry" | "rejected";

type GuestToastActionsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { copyText: string | undefined; dismiss: boolean };
  copyOutcome?: CopyOutcome;
};

export const guestToastActionsLocale = "es";

export const guestToastActionsStates: readonly GuestToastActionsState[] = [
  { id: "guest-toast-actions-base", width: 320, direction: "ltr", props: { copyText: "Toast details", dismiss: true } },
  { id: "guest-toast-actions-copy-only", width: 320, direction: "ltr", props: { copyText: "Copy without dismiss", dismiss: false } },
  { id: "guest-toast-actions-dismiss-only", width: 320, direction: "ltr", props: { copyText: undefined, dismiss: true } },
  { id: "guest-toast-actions-empty", width: 320, direction: "ltr", props: { copyText: undefined, dismiss: false } },
  { id: "guest-toast-actions-empty-copy", width: 320, direction: "ltr", props: { copyText: "", dismiss: false } },
  { id: "guest-toast-actions-pending", width: 320, direction: "ltr", props: { copyText: "Clipboard request in flight", dismiss: true }, copyOutcome: "pending" },
  {
    id: "guest-toast-actions-narrow",
    width: 148,
    direction: "ltr",
    props: { copyText: "  The guest supplied a long diagnostic message with more detail than fits in the notification.\nThe entire message must reach the clipboard.\n", dismiss: true },
    copyOutcome: "retry",
  },
  { id: "guest-toast-actions-rtl", width: 320, direction: "rtl", props: { copyText: "تفاصيل الإشعار", dismiss: true }, copyOutcome: "rejected" },
];
