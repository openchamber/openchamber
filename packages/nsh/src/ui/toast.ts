import { Clipboard, signal } from "nsh";
import type { JSX, Signal } from "nsh";
import { ToastManager } from "nsh/base";
import type { ToastEntry } from "nsh/base";

import { engineStart } from "../web/page/start/engine";
import type { ToastKind } from "./sonner.states";

export type { ToastKind };

export type ToastButton = { label: string; onClick: () => void };

export type ToastOptions = {
  id?: string;
  description?: string | readonly string[];
  body?: () => JSX.Element;
  pinned?: boolean;
  icon?: JSX.Element;
  action?: ToastButton;
  cancel?: ToastButton;
  duration?: number;
  toasterId?: string;
  onDismiss?: () => void;
};

export type ToastContent = {
  id: string;
  kind: ToastKind;
  title: string;
  description?: string | readonly string[];
  body?: () => JSX.Element;
  pinned?: boolean;
  icon?: JSX.Element;
  action?: ToastButton;
  cancel?: ToastButton;
  duration: number;
  timed: boolean;
  onDismiss?: () => void;
};

export const DEFAULT_TOAST_DURATION_MS = 4000;
const TICK_MS = 50;
const VISIBLE = 3;

export type Toaster = {
  readonly manager: ToastManager;
  shown: Signal<ToastEntry[]>;
  contents: Signal<Record<string, ToastContent>>;
  expanded: Signal<boolean>;
  remaining: Map<string, number>;
  starting: Set<string>;
  lastTick: number;
  timer?: number;
};

const toasters = new Map<string, Toaster>();
let count = 0;

export function toasterOf(id = "default"): Toaster {
  let toaster = toasters.get(id);
  if (!toaster) {
    let manager: ToastManager | undefined;
    toaster = {
      get manager() { return manager ??= new ToastManager(); },
      shown: signal<ToastEntry[]>([]),
      contents: signal({}),
      expanded: signal(false),
      remaining: new Map(),
      starting: new Set(),
      lastTick: performance.now(),
    };
    toasters.set(id, toaster);
  }
  return toaster;
}

export function toastTimeLeft(id: string, toasterId?: string): number {
  const toaster = toasterOf(toasterId);
  const left = toaster.remaining.get(id) ?? 0;
  if (toaster.starting.has(id) || toaster.expanded()) return left;
  return Math.max(0, left - (performance.now() - toaster.lastTick));
}

function schedule(toaster: Toaster) {
  if (engineStart()?.waiting()) return;
  if (toaster.timer !== undefined) clearTimeout(toaster.timer);
  toaster.timer = undefined;
  if (toaster.manager.isEmpty()) return;
  const moving = toaster.manager.entries().some((entry) => entry.status !== "present");
  let wait = moving ? TICK_MS : Number.POSITIVE_INFINITY;
  if (!toaster.expanded()) for (const left of toaster.remaining.values()) wait = Math.min(wait, left);
  if (toaster.starting.size > 0) wait = 0;
  if (Number.isFinite(wait)) toaster.timer = setTimeout(() => {
    tick(toaster, true);
  }, Math.max(1, wait));
}

function tick(toaster: Toaster, fromTimer = false) {
  if (engineStart()?.waiting()) return;
  const now = performance.now();
  const elapsed = now - toaster.lastTick;
  toaster.lastTick = now;
  if (!toaster.expanded()) {
    for (const [id, left] of toaster.remaining) {
      if (toaster.starting.has(id)) continue;
      const next = left - elapsed;
      if (next <= 0) {
        toaster.remaining.delete(id);
        toaster.manager.dismiss(id);
      } else {
        toaster.remaining.set(id, next);
      }
    }
  }
  if (fromTimer) toaster.starting.clear();
  const advanced = toaster.manager.advance(toaster.expanded());
  if (advanced.removed.length > 0) {
    const contents = { ...toaster.contents() };
    for (const gone of advanced.removed) {
      contents[gone.id]?.onDismiss?.();
      delete contents[gone.id];
      toaster.remaining.delete(gone.id);
    }
    toaster.contents.set(contents);
  }
  if (advanced.changed) toaster.shown.set(toaster.manager.visible(VISIBLE));
  schedule(toaster);
}

export function setToasterExpanded(toaster: Toaster, expanded: boolean) {
  if (toaster.expanded() === expanded) return;
  tick(toaster);
  toaster.expanded.set(expanded);
  schedule(toaster);
}

function show(kind: ToastKind, title: string, options: ToastOptions = {}, timed = false): string {
  const id = options.id ?? `toast-${++count}`;
  const start = engineStart();
  if (start?.waiting()) {
    start.whenReady(() => { show(kind, title, { ...options, id }, timed); });
    return id;
  }
  const toaster = toasterOf(options.toasterId);
  const duration = kind === "loading" ? Number.POSITIVE_INFINITY : (options.duration ?? DEFAULT_TOAST_DURATION_MS);
  tick(toaster);
  toaster.contents.set({
    ...toaster.contents(),
    [id]: {
      id,
      kind,
      title,
      description: options.description,
      body: options.body,
      pinned: options.pinned,
      icon: options.icon,
      action: options.action,
      cancel: options.cancel,
      duration,
      timed: timed && Number.isFinite(duration),
      onDismiss: options.onDismiss,
    },
  });
  toaster.manager.push(id, id, { timeout: null });
  toaster.starting.add(id);
  if (Number.isFinite(duration)) toaster.remaining.set(id, duration);
  else toaster.remaining.delete(id);
  toaster.shown.set(toaster.manager.visible(VISIBLE));
  schedule(toaster);
  return id;
}

export function descriptionLines({ description }: Pick<ToastOptions, "description">): readonly string[] {
  return [description ?? []].flat().filter(Boolean);
}

export function toastCopyText(title: string, options: ToastOptions = {}): string {
  return descriptionLines(options).join(" ") || title;
}

function withCopy(title: string, options: ToastOptions = {}): ToastOptions {
  return {
    ...options,
    action: options.action ?? { label: "Copy", onClick: () => void Clipboard.writeText(toastCopyText(title, options)) },
  };
}

export function dismissToast(id?: string, toasterId?: string) {
  const start = engineStart();
  if (start?.waiting()) {
    start.whenReady(() => { dismissToast(id, toasterId); });
    return;
  }
  const targets = toasterId ? [toasterOf(toasterId)] : [...toasters.values()];
  for (const toaster of targets) {
    tick(toaster);
    if (id === undefined) {
      toaster.manager.dismissAll();
      toaster.remaining.clear();
    } else {
      toaster.manager.dismiss(id);
      toaster.remaining.delete(id);
    }
    toaster.shown.set(toaster.manager.visible(VISIBLE));
    schedule(toaster);
  }
}

export const toast = Object.assign((title: string, options?: ToastOptions) => show("default", title, options), {
  success: (title: string, options?: ToastOptions) => show("success", title, options, true),
  info: (title: string, options?: ToastOptions) => show("info", title, options, true),
  error: (title: string, options?: ToastOptions) => show("error", title, withCopy(title, options), true),
  warning: (title: string, options?: ToastOptions) => show("warning", title, withCopy(title, options), true),
  loading: (title: string, options?: ToastOptions) => show("loading", title, options),
  message: (title: string, options?: ToastOptions) => show("default", title, options),
  dismiss: dismissToast,
});

export type PlainToastOptions = ToastOptions & { timed?: boolean };

const plain = (kind: ToastKind) => (title: string, options?: PlainToastOptions) => show(kind, title, options, options?.timed);

export const plainToast = Object.assign(plain("default"), {
  success: plain("success"),
  info: plain("info"),
  error: plain("error"),
  warning: plain("warning"),
  loading: plain("loading"),
  message: plain("default"),
  dismiss: dismissToast,
});
