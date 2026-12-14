type FixtureAction = {
  id: string;
  label: string;
  icon?: "check" | "external-link";
};

type MessageExtraActionButtonsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  actions?: FixtureAction[];
  open?: boolean;
};

export const messageExtraActionButtonsStates: readonly MessageExtraActionButtonsState[] = [
  { id: "message-extra-action-buttons-absent", width: 440, direction: "ltr" },
  { id: "message-extra-action-buttons-empty", width: 440, direction: "ltr", actions: [] },
  {
    id: "message-extra-action-buttons-base",
    width: 440,
    direction: "ltr",
    actions: [
      { id: "review", label: "Mark for review", icon: "check" },
      { id: "open", label: "Open in workspace", icon: "external-link" },
    ],
  },
  {
    id: "message-extra-action-buttons-narrow",
    width: 72,
    direction: "ltr",
    actions: [{ id: "review", label: "Mark for review" }],
  },
  {
    id: "message-extra-action-buttons-rtl",
    width: 440,
    direction: "rtl",
    actions: [
      { id: "review", label: "إضافة هذه الرسالة إلى قائمة المراجعة في مساحة العمل المشتركة", icon: "check" },
      { id: "open", label: "فتح في مساحة العمل", icon: "external-link" },
    ],
    open: true,
  },
];
