import { effect, platform, untracked, UrlScheme, type Accessor } from "nsh";

import { parseRoute } from "@/lib/router/parseRoute";
import { ROUTE_PARAMS } from "@/lib/router/types";
import { pageWindow } from "@/lib/pageWindow";
import { resolveSettingsSlug } from "@/lib/settings/metadata";
import { useUIStore } from "@/stores/useUIStore";

export function settingsAddress(url: string, page: string | null): string | null {
  if (!URL.canParse(url)) return null;
  const address = new URL(url);
  const next = page === null ? null : page.trim() || "home";
  if (address.searchParams.get(ROUTE_PARAMS.SETTINGS) === next) return null;
  if (next) address.searchParams.set(ROUTE_PARAMS.SETTINGS, next);
  else address.searchParams.delete(ROUTE_PARAMS.SETTINGS);
  return address.href;
}

let pageInAddress = false;

function writeAddress(page: string | null, history: "push" | "replace"): void {
  pageInAddress = page !== null;
  const url = UrlScheme.url();
  const next = url ? settingsAddress(url, page) : null;
  if (next) UrlScheme.setUrl(next, { history });
}

export function watchWebSettingsRoute({ windowed = false }: { windowed?: boolean } = {}): (() => void) | undefined {
  if (platform.os !== "web") return undefined;
  let openedFromAddress = false;
  let opening: ReturnType<typeof setTimeout> | undefined;
  const openFromAddress = (url: string | null) => {
    clearTimeout(opening);
    if (!url || !URL.canParse(url)) return;
    const { settingsPath } = parseRoute(new URL(url).searchParams);
    const state = useUIStore.getState();
    if (!settingsPath) {
      if (state.isSettingsDialogOpen) state.setSettingsDialogOpen(false);
      return;
    }
    state.setSettingsPage(resolveSettingsSlug(settingsPath));
    if (state.isSettingsDialogOpen) return;
    opening = setTimeout(() => {
      writeAddress(null, "replace");
      openedFromAddress = windowed;
      state.setSettingsDialogOpen(true);
    }, 0);
  };
  const stopClose = useUIStore.subscribe((state, previous) => {
    if (state.isSettingsDialogOpen || !previous.isSettingsDialogOpen || !openedFromAddress) return;
    openedFromAddress = false;
    const { history, location } = pageWindow();
    if (pageInAddress && settingsAddress(location.href, null) === null) setTimeout(() => history.back(), 0);
  });
  untracked(() => {
    const url = UrlScheme.url();
    if (url && settingsAddress(url, null)) openFromAddress(url);
  });
  const stopChange = UrlScheme.on("change", ({ url }) => openFromAddress(url));
  const stopOpen = UrlScheme.on("open", ({ url }) => openFromAddress(url));
  return () => {
    clearTimeout(opening);
    stopClose();
    stopChange();
    stopOpen();
  };
}

export function showSettingsInAddress(open: Accessor<boolean>, page: Accessor<string>): void {
  if (platform.os !== "web") return;
  let shown: string | null = null;
  effect(() => {
    const next = open() ? page() : null;
    const previous = shown;
    shown = next;
    if (next === previous) return;
    const history = previous === null || previous === "home" ? "replace" : "push";
    const timer = setTimeout(() => writeAddress(next, history), 0);
    return () => clearTimeout(timer);
  });
}
