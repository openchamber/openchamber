import type { ToastRequest } from "@openchamber/sdk";
import { toast } from "sonner";

import { copyTextToClipboard } from "@/lib/clipboard";

const TOAST_WINDOW_MS = 10_000;
const TOASTS_PER_WINDOW = 5;
const recentToasts = new Map<string, number[]>();
let shown = 0;

type ToastLabel = "contextPanel.plugin.toast.copy" | "contextPanel.plugin.toast.ok";

export const allowGuestToast = (guestId: string, now: number): boolean => {
  const recent = (recentToasts.get(guestId) ?? []).filter((at) => now - at < TOAST_WINDOW_MS);
  const allowed = recent.length < TOASTS_PER_WINDOW;
  recentToasts.set(guestId, allowed ? [...recent, now] : recent);
  return allowed;
};

export const showGuestToast = (request: ToastRequest, guestId: string, translate: (key: ToastLabel) => string, from?: { name: string }): void => {
  if (!allowGuestToast(guestId, Date.now())) return;
  const copiesByDefault = from !== undefined && request.kind === "error";
  const copyText = request.copy === true ? request.message : request.copy ? request.copy.text : copiesByDefault ? request.message : undefined;
  const dismiss = request.dismiss === true || request.persistent === true;
  if (copyText === undefined && !dismiss) {
    if (from) toast[request.kind](request.message, { description: from.name });
    else toast[request.kind](request.message);
    return;
  }
  shown += 1;
  const id = `guest-toast:${guestId}:${shown}`;
  toast[request.kind](request.message, {
    id,
    description: from?.name,
    action: copyText === undefined ? undefined : { label: translate("contextPanel.plugin.toast.copy"), onClick: () => void copyTextToClipboard(copyText) },
    cancel: dismiss ? { label: translate("contextPanel.plugin.toast.ok"), onClick: () => toast.dismiss(id) } : undefined,
    duration: request.persistent ? Infinity : undefined,
  });
};
