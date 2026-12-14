import type { BrowserHistoryEntry } from "@/lib/browser/history";

export type BrowserToolbarState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  home: boolean;
  extras: boolean;
  zoomReset: boolean;
  props: {
    address: string;
    addressMark?: { icon: "lock"; label: string };
    suggestions: readonly BrowserHistoryEntry[];
    canOpenExternal: boolean;
    canGoBack: boolean;
    canGoForward: boolean;
    isLoading: boolean;
    isAnnotating: boolean;
    isDeviceBarOpen: boolean;
    zoomPercent: number;
  };
};

const SUGGESTIONS: readonly BrowserHistoryEntry[] = [
  { url: "http://localhost:5173/dashboard", title: "Dashboard", lastVisitedAt: 1_767_000_000_000 },
  { url: "http://localhost:5173/settings/profile", title: "Profile settings", lastVisitedAt: 1_766_999_000_000 },
];

const base: BrowserToolbarState["props"] = {
  address: "http://localhost:5173/dashboard?tab=activity",
  suggestions: SUGGESTIONS,
  canOpenExternal: true,
  canGoBack: true,
  canGoForward: false,
  isLoading: false,
  isAnnotating: false,
  isDeviceBarOpen: false,
  zoomPercent: 100,
};

const state = (
  id: string,
  props: Partial<BrowserToolbarState["props"]> = {},
  extra: { width?: number; direction?: "ltr" | "rtl"; home?: boolean; extras?: boolean; zoomReset?: boolean } = {},
): BrowserToolbarState => ({
  id,
  width: extra.width ?? 640,
  direction: extra.direction ?? "ltr",
  home: extra.home ?? false,
  extras: extra.extras ?? false,
  zoomReset: extra.zoomReset ?? false,
  props: { ...base, ...props },
});

export const browserToolbarStates: readonly BrowserToolbarState[] = [
  state("browser-toolbar-base"),
  state("browser-toolbar-loading", { isLoading: true, canGoForward: true }),
  state("browser-toolbar-full", { isAnnotating: true, isDeviceBarOpen: true }, { home: true, extras: true }),
  state("browser-toolbar-mark", { addressMark: { icon: "lock", label: "Opened by the agent" } }, { home: true }),
  state("browser-toolbar-zoomed", { zoomPercent: 125 }, { extras: true, zoomReset: true }),
  state("browser-toolbar-no-external", { canOpenExternal: false, canGoBack: false, address: "" }),
  state("browser-toolbar-long", { address: "https://preview.openchamber.dev/projects/openchamber/sessions/ses_01JZ9/messages?filter=assistant&page=4" }, { extras: true }),
  state("browser-toolbar-narrow", { isAnnotating: true }, { width: 300, home: true, extras: true }),
  state("browser-toolbar-rtl", {}, { direction: "rtl", extras: true }),
];
