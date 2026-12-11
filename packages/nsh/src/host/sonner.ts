// packages/ui calls `toast` from "sonner" (directly, and through components/ui/toast,
// which adds the countdown and the Copy action). NSH draws no DOM, so sonner's own
// toaster never shows. nsh.json aliases "sonner" here: the same API puts the toast on
// the native toaster (src/ui/toast.ts, drawn by src/ui/sonner.tsx).
import { dismissToast, toast as nativeToast, toasterOf } from "../ui/toast";
import type { ToastButton, ToastOptions } from "../ui/toast";

type Node = unknown;
type Button = { label: Node; onClick?: (event: unknown) => void };

export type ExternalToast = {
  id?: string | number;
  description?: Node | (() => Node);
  action?: Button | Node;
  cancel?: Button | Node;
  duration?: number;
  toasterId?: string;
  onDismiss?: (toast: { id: string }) => void;
  onAutoClose?: (toast: { id: string }) => void;
  className?: string;
  style?: unknown;
  [key: string]: unknown;
};

export type ToasterProps = Record<string, unknown>;

// What a React node says, as React's toast wrapper reads it for Copy.
function textOf(value: Node): string {
  if (value == null || typeof value === "boolean") return "";
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(textOf).join(" ").trim();
  if (typeof value === "object" && "props" in value) {
    // SAFETY: a React element keeps its children in props; anything else reads as no text.
    return textOf((value as { props?: { children?: Node } }).props?.children);
  }
  return "";
}

function button(value: Button | Node | undefined): ToastButton | undefined {
  if (!value || typeof value !== "object" || !("label" in value)) return undefined;
  const { label, onClick } = value as Button;
  return { label: textOf(label), onClick: () => onClick?.({ preventDefault() {}, stopPropagation() {} }) };
}

function options(data: ExternalToast | undefined): ToastOptions {
  if (!data) return {};
  const description = typeof data.description === "function" ? data.description() : data.description;
  const id = data.id === undefined ? undefined : String(data.id);
  const text = textOf(description);
  return {
    id,
    description: text || undefined,
    action: button(data.action),
    cancel: button(data.cancel),
    duration: data.duration,
    toasterId: data.toasterId,
    onDismiss: data.onDismiss || data.onAutoClose
      ? () => {
          const toastId = { id: id ?? "" };
          data.onDismiss?.(toastId);
          data.onAutoClose?.(toastId);
        }
      : undefined,
  };
}

type Show = (message: Node, data?: ExternalToast) => string;
const kind = (show: (title: string, options?: ToastOptions) => string): Show => (message, data) => show(textOf(message), options(data));

type PromiseData<T> = ExternalToast & {
  loading?: Node;
  success?: Node | ((value: T) => Node);
  error?: Node | ((error: unknown) => Node);
  finally?: () => void;
};

function promise<T>(work: Promise<T> | (() => Promise<T>), data: PromiseData<T> = {}) {
  const run = typeof work === "function" ? work() : work;
  const id = data.loading === undefined ? String(data.id ?? `toast-promise-${Date.now()}`) : nativeToast.loading(textOf(data.loading), options(data));
  const pick = <V>(value: Node | ((input: V) => Node), input: V) => (typeof value === "function" ? (value as (input: V) => Node)(input) : value);
  void run.then(
    (value) => {
      if (data.success !== undefined) nativeToast.success(textOf(pick(data.success, value)), { ...options(data), id });
      else dismissToast(id);
    },
    (error: unknown) => {
      if (data.error !== undefined) nativeToast.error(textOf(pick(data.error, error)), { ...options(data), id });
      else dismissToast(id);
    },
  ).finally(() => data.finally?.());
  return { unwrap: () => run, id };
}

const base: Show = kind(nativeToast);

export const toast = Object.assign(base, {
  success: kind(nativeToast.success),
  info: kind(nativeToast.info),
  error: kind(nativeToast.error),
  warning: kind(nativeToast.warning),
  loading: kind(nativeToast.loading),
  message: kind(nativeToast.message),
  // A custom toast renders React content NSH cannot draw; its text shows as a plain toast.
  custom: (render: (id: string) => Node, data?: ExternalToast) => {
    const id = String(data?.id ?? `toast-custom-${Date.now()}`);
    const text = textOf(render(id));
    return text ? nativeToast(text, { ...options(data), id }) : id;
  },
  promise,
  dismiss: (id?: string | number) => {
    dismissToast(id === undefined ? undefined : String(id));
    return id;
  },
  getHistory: () => [] as unknown[],
  // The toasts on screen, by id, as sonner lists them (callers dismiss by id). History is
  // not kept natively: getHistory stays empty.
  getToasts: (toasterId?: string) => toasterOf(toasterId).manager.entries().map((entry) => ({ id: entry.id })),
});

/** sonner's toaster component: NSH draws toasts with src/ui/sonner.tsx, so this renders nothing. */
export function Toaster(_props?: ToasterProps): null {
  return null;
}
