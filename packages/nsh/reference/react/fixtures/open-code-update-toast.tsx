import * as React from "react";

import { OpenCodeUpdateToast } from "@/components/update/OpenCodeUpdateToast";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";
import { getDeferredSafeStorage } from "@/stores/utils/safeStorage";

import {
  DISMISSED_KEY, FIXTURE_HEIGHT, FIXTURE_WIDTH, OPEN_CODE_UPDATE_UNIT, SERVER_ERROR, VERSION,
  selectUpdateToastState,
} from "../../../src/ui/open-code-update-toast.states";
import { Tagger } from "./tag";

const announce = () => window.dispatchEvent(new CustomEvent("openchamber:opencode-update-available", { detail: { version: VERSION } }));

function AnnounceUpdate() {
  React.useEffect(() => {
    const timer = window.setTimeout(announce, 0);
    return () => window.clearTimeout(timer);
  }, []);
  return null;
}

export function OpenCodeUpdateToastFixture() {
  const params = new URLSearchParams(location.search);
  const state = selectUpdateToastState(params.get("state") ?? (location.hash.slice(1) || params.get("unit") || OPEN_CODE_UPDATE_UNIT));
  const [ready, setReady] = React.useState(false);
  const started = React.useRef(false);

  React.useLayoutEffect(() => {
    const originalFetch = window.fetch;
    const previousEnabled = useUIStore.getState().showOpenCodeUpdateNotifications;
    const storage = getDeferredSafeStorage();
    const previousDismissed = storage.getItem(DISMISSED_KEY);
    let mounted = true;
    useUIStore.setState({ showOpenCodeUpdateNotifications: state.enabled });
    if (state.dismissedVersion) storage.setItem(DISMISSED_KEY, state.dismissedVersion);
    else storage.removeItem(DISMISSED_KEY);

    window.fetch = async (input, init) => {
      const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
      if (path.endsWith("/api/opencode/upgrade-status")) return Response.json(state.status);
      if (path.endsWith("/api/opencode/upgrade")) {
        switch (state.outcome) {
          case "pending": return new Promise<never>(() => {});
          case "version": return Response.json({ success: true, version: VERSION });
          case "no-version": return Response.json({ success: true });
          case "error": return Response.json({ success: false, error: SERVER_ERROR }, { status: 500 });
          case "fallback-error": return Promise.reject(null);
        }
      }
      if (path.endsWith("/api/config/reload")) return Response.json({ requiresManualRestart: true });
      if (path.endsWith("/api/config/settings")) return Response.json({});
      return originalFetch(input, init);
    };
    void useI18nStore.getState().setLocale(state.locale).then((loaded) => {
      if (mounted && loaded) setReady(true);
    });

    return () => {
      mounted = false;
      window.fetch = originalFetch;
      useUIStore.setState({ showOpenCodeUpdateNotifications: previousEnabled });
      if (previousDismissed === null) storage.removeItem(DISMISSED_KEY);
      else storage.setItem(DISMISSED_KEY, previousDismissed);
    };
  }, [state]);

  const tag = React.useCallback((root: HTMLElement) => {
    const { dictionary } = useI18nStore.getState();
    for (const item of root.querySelectorAll<HTMLElement>("[data-sonner-toast]")) {
      const title = item.querySelector("[data-title]");
      const isOffer = title?.textContent === dictionary["opencodeUpdate.toast.available.title"];
      if (isOffer && state.startUpgrade) {
        const action = item.querySelector<HTMLButtonElement>("[data-action]");
        if (action && !started.current) {
          started.current = true;
          requestAnimationFrame(() => action.click());
        }
        continue;
      }
      if (state.startUpgrade && state.outcome !== "pending"
        && title?.textContent === dictionary["opencodeUpdate.toast.upgrading.title"]) continue;
      const id = `${state.id}-${isOffer ? "offer" : "progress"}`;
      item.dataset.testid = id;
      root.querySelector("[data-update-toast-frame]")?.setAttribute("data-testid", `${state.id}-frame`);
      for (const [part, selector] of [
        ["title", "[data-title]"],
        ["description", "[data-description]"],
        ["icon", "[data-icon]"],
        ["action", "[data-action]"],
        ["close", "[data-close-button]"],
      ] as const) {
        item.querySelector(selector)?.setAttribute("data-testid", `${id}-${part}`);
      }
    }
  }, [state]);

  const narrow = state.width === 320;
  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", justifyContent: "center", width: FIXTURE_WIDTH, height: FIXTURE_HEIGHT }}>
        <div data-update-toast-frame data-testid={state.visible ? undefined : `${state.id}-frame`} dir={state.direction} style={{ width: state.width, height: FIXTURE_HEIGHT }} />
        {narrow ? <style>{`[data-sonner-toaster] { --width: ${state.width - 48}px !important; }`}</style> : null}
        {ready && (
          <>
            <Toaster position="bottom-center" offset={narrow ? (FIXTURE_WIDTH - state.width) / 2 + 24 : undefined} />
            <OpenCodeUpdateToast />
            <AnnounceUpdate />
          </>
        )}
      </div>
    </I18nProvider>
  );
}
