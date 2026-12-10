export type ToastKind = "success" | "info" | "warning" | "error" | "loading" | "default";
export type ToastPosition = "top-left" | "top-center" | "top-right" | "bottom-left" | "bottom-center" | "bottom-right";

export type ToastState = {
  id: string;
  position: ToastPosition;
  kind: ToastKind;
  title: string;
  description?: string;
  action?: string;
  cancel?: string;
};

export const TOAST_FIXTURE = { width: 1280, height: 800 };
export const TOAST_DURATION_MS = 600000;

export const toastStates: ToastState[] = [
  { id: "toast-success", position: "top-left", kind: "success", title: "Session saved", description: "3 files changed" },
  { id: "toast-info", position: "top-center", kind: "info", title: "An update is ready" },
  { id: "toast-error", position: "top-right", kind: "error", title: "Couldn't reach the server", description: "Check the connection and try again" },
  { id: "toast-warning", position: "bottom-left", kind: "warning", title: "The disk is almost full" },
  { id: "toast-loading", position: "bottom-center", kind: "loading", title: "Saving images" },
  { id: "toast-default", position: "bottom-right", kind: "default", title: "Message archived", action: "Undo", cancel: "Keep" },
];
