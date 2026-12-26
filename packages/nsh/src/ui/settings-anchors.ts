import { cleanup, signal } from "nsh";
import type { ViewRef } from "nsh";

import { plainRef } from "../web/page/plain-ref";

const HIGHLIGHT_MS = 1600;
const NOTIFICATION_FALLBACK = "notifications.delivery";
const NOTIFICATION_KINDS = new Set(["notifications.workDone", "notifications.waitingOnYou"]);

export const SETTINGS_SEARCH_HIGHLIGHT_CLASS = "rounded bg-primary-base/7";

const anchors = new Map<string, ViewRef>();
const highlighted = signal<string | null>(null);
let clearTimer: ReturnType<typeof setTimeout> | null = null;

export type SettingsAnchor = {
  ref: (view: ViewRef) => void;
  highlightClass: () => string | undefined;
};

export function settingsAnchor(id: () => string | undefined): SettingsAnchor {
  let registered: { id: string; view: ViewRef } | null = null;
  const release = () => {
    if (registered && anchors.get(registered.id) === registered.view) anchors.delete(registered.id);
    registered = null;
  };
  cleanup(release);
  return {
    ref: plainRef((view) => {
      release();
      const key = id();
      if (!key) return;
      registered = { id: key, view };
      anchors.set(key, view);
    }),
    highlightClass: () => {
      const key = id();
      return key !== undefined && highlighted() === key ? SETTINGS_SEARCH_HIGHLIGHT_CLASS : undefined;
    },
  };
}

const anchorFor = (id: string): string | null => {
  if (anchors.has(id)) return id;
  return NOTIFICATION_KINDS.has(id) && anchors.has(NOTIFICATION_FALLBACK) ? NOTIFICATION_FALLBACK : null;
};

export function revealSettingsAnchor(id: string): boolean {
  const key = anchorFor(id);
  if (key === null) return false;
  anchors.get(key)?.reveal({ vertical: "center", animated: true });
  highlighted.set(key);
  if (clearTimer) clearTimeout(clearTimer);
  clearTimer = setTimeout(() => {
    clearTimer = null;
    highlighted.set(null);
  }, HIGHLIGHT_MS);
  return true;
}
