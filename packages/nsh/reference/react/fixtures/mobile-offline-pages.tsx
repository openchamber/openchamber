import { useEffect, useRef, useState } from "react";

import { openDeepLinkUrl } from "@/apps/deepLinkNavigation";
import { MobileDisconnectedHome } from "@/apps/MobileOfflinePages";
import { Button } from "@/components/ui/button";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { phonePages } from "@/lib/account/phonePagesNative";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import { createWebAPIs } from "../../../../web/src/api/index";
import { mobileOfflinePagesFixtureState, offlineDocument, offlineItems } from "../../../src/ui/mobile-offline-pages.states";

const web = createWebAPIs();
const openPages = () => openDeepLinkUrl("openchamber://pages");

function Frame({ state, onLoad }: { state: ReturnType<typeof mobileOfflinePagesFixtureState>; onLoad: () => void }) {
  const { id, start, width, height, direction, notice } = state;
  const { t } = useI18n();
  useEffect(() => {
    if (start !== "closed") openPages();
    let opened = false;
    const tag = () => {
      const root = document.getElementById("mobile-surface-root");
      if (!root) return;
      root.dir = direction;
      for (const surface of root.querySelectorAll('[role="dialog"]')) {
        const list = surface.getAttribute("aria-label") === t("contextPanel.mode.pages");
        const part = list ? "pages" : "detail";
        surface.setAttribute("data-testid", `${id}-${part}`);
        surface.querySelector("button")?.setAttribute("data-testid", `${id}-${part}-close`);
        const rows = [...surface.querySelectorAll("li > button")];
        const items = surface.querySelector("ul");
        if (list) {
          items?.setAttribute("data-testid", `${id}-list`);
          rows.forEach((row, index) => {
            const item = offlineItems[index];
            if (item) row.setAttribute("data-testid", `${id}-row-${item.receivedId}`);
          });
        }
        if (list && start === "detail" && !opened && rows[0] instanceof HTMLButtonElement) {
          opened = true;
          rows[0].click();
        }
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    tag();
    return () => observer.disconnect();
  }, [id, direction, start, t]);
  return (
    <div dir={direction} style={{ width, height }} className="flex flex-col bg-background text-foreground">
      <Button data-testid={`${id}-link`} size="xs" variant="ghost" onClick={openPages}>Pages link</Button>
      {start === "pending" ? <Button data-testid={`${id}-load`} size="xs" variant="ghost" onClick={onLoad}>Load saved pages</Button> : null}
      <div data-testid={id} className="min-h-0 flex-1">
        <MobileDisconnectedHome onConnected={() => {}} notice={notice ? { kind: notice, label: "Documentation Mac" } : null} />
      </div>
    </div>
  );
}

export function MobileDisconnectedHomeFixture() {
  const [state] = useState(() => mobileOfflinePagesFixtureState(new URLSearchParams(location.search).get("case")));
  const [ready, setReady] = useState(false);
  const load = useRef<(() => void) | null>(null);
  useEffect(() => {
    const key = "openchamber.accountApiUrl";
    const previous = localStorage.getItem(key);
    const native = Object.getOwnPropertyDescriptor(window, "Capacitor");
    const { isMobile } = useUIStore.getState();
    Object.defineProperty(window, "Capacitor", { configurable: true, value: { isNativePlatform: () => true, getPlatform: () => "ios" } });
    localStorage.setItem(key, "https://fixture.openchamber.dev");
    useUIStore.setState({ isMobile: true });
    const service = phonePages();
    const { list, subscribe, get, html, sync } = service;
    let resolveList: ((items: typeof offlineItems) => void) | undefined;
    let loaded = state.start !== "pending";
    service.list = () => loaded ? Promise.resolve(state.start === "empty" ? [] : offlineItems) : new Promise((resolve) => { resolveList = resolve; });
    service.subscribe = () => () => {};
    service.get = async (id) => id === offlineDocument.receivedId ? offlineDocument : { ...offlineDocument, ...offlineItems[1], source: null, answer: null };
    service.html = async () => "<p>The documentation is ready for review.</p>";
    service.sync = async () => {};
    load.current = () => { loaded = true; resolveList?.(offlineItems); };
    setReady(true);
    return () => {
      Object.assign(service, { list, subscribe, get, html, sync });
      useUIStore.setState({ isMobile });
      if (native) Object.defineProperty(window, "Capacitor", native);
      else Reflect.deleteProperty(window, "Capacitor");
      if (previous === null) localStorage.removeItem(key);
      else localStorage.setItem(key, previous);
    };
  }, [state]);
  return (
    <RuntimeAPIContext.Provider value={web}>
      <I18nProvider>
        <ThemeSystemProvider>
          {ready ? <Frame state={state} onLoad={() => load.current?.()} /> : null}
        </ThemeSystemProvider>
      </I18nProvider>
    </RuntimeAPIContext.Provider>
  );
}
