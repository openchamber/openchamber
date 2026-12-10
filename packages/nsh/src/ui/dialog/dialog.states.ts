export type DialogState = {
  unit: "dialog" | "dialog-full";
  trigger: string;
  title: string;
  description: string;
  field: { label: string; placeholder: string };
  cancel: string;
  confirm: string;
  fullWindow: boolean;
  showCloseButton: boolean;
  autoFocusField: boolean;
};

export const DIALOG_FRAME = { width: 640, height: 480 };

export const dialogStates = {
  dialog: {
    unit: "dialog",
    trigger: "Rename",
    title: "Rename session",
    description: "Give this session a name you will find later.",
    field: { label: "Session name", placeholder: "Session name" },
    cancel: "Cancel",
    confirm: "Save",
    fullWindow: false,
    showCloseButton: true,
    autoFocusField: true,
  },
  "dialog-full": {
    unit: "dialog-full",
    trigger: "History",
    title: "Session history",
    description: "Every change made in this session.",
    field: { label: "Filter", placeholder: "Filter" },
    cancel: "Cancel",
    confirm: "Done",
    fullWindow: true,
    showCloseButton: false,
    autoFocusField: false,
  },
} satisfies Record<DialogState["unit"], DialogState>;

export const dialogTestIds = {
  trigger: "dialog-trigger",
  backdrop: "dialog-backdrop",
  popup: "dialog-popup",
  header: "dialog-header",
  title: "dialog-title",
  description: "dialog-description",
  footer: "dialog-footer",
  cancel: "dialog-cancel",
  confirm: "dialog-confirm",
  field: "dialog-field",
};
