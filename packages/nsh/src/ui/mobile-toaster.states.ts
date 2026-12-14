import type { ToastKind } from "./sonner.states";

type BannerState = {
  id: string;
  width: number;
  locale?: "ar";
  safeAreaTop?: number;
  visualViewportOffsetTop?: number;
  noVisualViewport?: boolean;
  kind?: ToastKind;
  details?: "update" | "settings";
  actions?: boolean;
};

export const mobileToasterStates: readonly [BannerState, ...BannerState[]] = [
  { id: "mobile-toaster-base", width: 1280, kind: "info" },
  { id: "mobile-toaster-empty", width: 1280 },
  { id: "mobile-toaster-actions", width: 1280, kind: "default", actions: true },
  { id: "mobile-toaster-success", width: 1280, kind: "success", details: "update" },
  { id: "mobile-toaster-warning", width: 1280, kind: "warning", details: "settings" },
  { id: "mobile-toaster-error", width: 1280, kind: "error", details: "settings" },
  { id: "mobile-toaster-loading", width: 1280, kind: "loading" },
  { id: "mobile-toaster-narrow", width: 320, kind: "info", details: "settings" },
  { id: "mobile-toaster-rtl", width: 360, kind: "info", locale: "ar", details: "settings" },
  { id: "mobile-toaster-notch", width: 390, kind: "info", safeAreaTop: 44 },
  { id: "mobile-toaster-panned", width: 1280, kind: "info", safeAreaTop: 44, visualViewportOffsetTop: 312.4 },
  { id: "mobile-toaster-negative-pan", width: 390, kind: "info", visualViewportOffsetTop: -9.7 },
  { id: "mobile-toaster-no-viewport", width: 390, kind: "info", noVisualViewport: true },
];

export const MOBILE_TOASTER_HEIGHT = 800;
export const MOBILE_TOASTER_DURATION_MS = 600000;
export const MOBILE_TOASTER_SETTINGS_FILE = "/home/user/.config/openchamber/settings.json.corrupted-backup";
export const MOBILE_TOASTER_UPDATE_VERSION = "2.4.4";

export function mobileToasterState(id: string | null): BannerState {
  return mobileToasterStates.find((state) => state.id === id) ?? mobileToasterStates[0];
}
