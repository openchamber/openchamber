import { dismissToast, plainToast as nativeToast, toasterOf } from "../ui/toast";
import { engineStart } from "../web/page/start/engine";
import type { PlainToastOptions, ToastButton } from "../ui/toast";

const APP_TOAST_TIMED_CLASS = "oc-toast-timed";

type ToastElement = { readonly props?: { readonly children?: ToastNode } };
type ToastNode = string | number | boolean | null | undefined | ToastElement | ToastNode[];
type ToastActionEvent = { preventDefault(): void; stopPropagation(): void };
type ToastAction = { readonly label: ToastNode; readonly onClick?: (event: ToastActionEvent) => void };
type ToastId = { readonly id: string };

export type ExternalToast = {
  id?: string | number;
  description?: ToastNode | (() => ToastNode);
  action?: ToastAction | ToastNode;
  cancel?: ToastAction | ToastNode;
  duration?: number;
  toasterId?: string;
  onDismiss?: (toast: ToastId) => void;
  onAutoClose?: (toast: ToastId) => void;
  className?: string;
};

export type ToasterProps = { readonly id?: string; readonly toasterId?: string };

function isObjectValue(value: ToastAction | ToastNode): value is ToastAction | ToastElement | ToastNode[] {
  return value instanceof Object;
}

function fragments(value: ToastNode): string {
  if (value === null || value === undefined || value === true || value === false) return "";
  if (!isObjectValue(value)) return String(value);
  if (Array.isArray(value)) return value.map(fragments).join("");
  return fragments(value.props?.children);
}

function textOf(value: ToastNode): string {
  return fragments(value).trim();
}

function isToastAction(value: ToastAction | ToastNode): value is ToastAction {
  return isObjectValue(value) && !Array.isArray(value) && "label" in value;
}

function button(value: ToastAction | ToastNode): ToastButton | undefined {
  if (!isToastAction(value)) return undefined;
  const { label, onClick } = value;
  return { label: textOf(label), onClick: () => onClick?.({ preventDefault() {}, stopPropagation() {} }) };
}

function options(data: ExternalToast | undefined): PlainToastOptions {
  if (!data) return {};
  const description = data.description instanceof Function ? data.description() : data.description;
  const id = data.id === undefined ? undefined : String(data.id);
  const text = textOf(description);
  return {
    id,
    description: text || undefined,
    action: button(data.action),
    cancel: button(data.cancel),
    duration: data.duration,
    toasterId: data.toasterId,
    timed: data.className?.split(" ").includes(APP_TOAST_TIMED_CLASS),
    onDismiss: data.onDismiss || data.onAutoClose
      ? () => {
          const toastId = { id: id ?? "" };
          data.onDismiss?.(toastId);
          data.onAutoClose?.(toastId);
        }
      : undefined,
  };
}

type Show = (message: ToastNode, data?: ExternalToast) => string;
const kind = (show: (title: string, options?: PlainToastOptions) => string): Show => (message, data) => show(textOf(message), options(data));

type PromiseData<T> = ExternalToast & {
  loading?: ToastNode;
  success?: ToastNode | ((value: T) => ToastNode);
  error?: ToastNode | ((cause: unknown) => ToastNode);
  finally?: () => void;
};

function contentFor<Input>(value: ToastNode | ((input: Input) => ToastNode), input: Input): ToastNode {
  return value instanceof Function ? value(input) : value;
}

function promise<T>(work: Promise<T> | (() => Promise<T>), data: PromiseData<T> = {}) {
  const run = work instanceof Function ? work() : work;
  const id = data.loading === undefined ? String(data.id ?? `toast-promise-${Date.now()}`) : nativeToast.loading(textOf(data.loading), options(data));
  void run.then(
    (value) => {
      if (data.success !== undefined) nativeToast.success(textOf(contentFor(data.success, value)), { ...options(data), id });
      else dismissToast(id);
    },
    (cause: unknown) => {
      if (data.error !== undefined) nativeToast.error(textOf(contentFor(data.error, cause)), { ...options(data), id });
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
  custom: (render: (id: string) => ToastNode, data?: ExternalToast) => {
    const id = String(data?.id ?? `toast-custom-${Date.now()}`);
    const text = textOf(render(id));
    return text ? nativeToast(text, { ...options(data), id }) : id;
  },
  promise,
  dismiss: (id?: string | number) => {
    dismissToast(id === undefined ? undefined : String(id));
    return id;
  },
  getHistory: (): ToastId[] => [],
  getToasts: (toasterId?: string) => engineStart()?.waiting() ? [] : toasterOf(toasterId).manager.entries().map((entry) => ({ id: entry.id })),
});

export function Toaster(_props?: ToasterProps): null {
  return null;
}
