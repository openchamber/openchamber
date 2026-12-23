import { useLayoutEffect, useRef, useState } from "react";

import { MobileAccountKeysSheet } from "@/apps/MobileAccountKeysSheet";
import { PauseClock } from "@/components/ui/pause-clock";
import { useAccountKeysPromptStore } from "@/lib/account/accountKeysPrompt";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { dict as english } from "@/lib/i18n/messages/en";

import { mobileAccountKeysSheetState } from "../../../src/ui/mobile-account-keys-sheet.states";

function selectedState() {
  const params = new URLSearchParams(location.search);
  return mobileAccountKeysSheetState(params.get("state") ?? (location.hash.slice(1) || params.get("unit") || undefined));
}

function tagPanel(root: HTMLElement) {
  const overlay = root.querySelector('[role="dialog"]');
  const sheet = overlay?.firstElementChild;
  if (!overlay || !sheet) return;
  const [header, content] = sheet.children;
  overlay.setAttribute("data-testid", "panel-overlay");
  sheet.setAttribute("data-testid", "panel-sheet");
  header.setAttribute("data-testid", "panel-header");
  header.querySelector("h2")?.setAttribute("data-testid", "panel-title");
  header.querySelector("button")?.setAttribute("data-testid", "panel-close");
  content.setAttribute("data-testid", "panel-content");
}

export function MobileAccountKeysSheetFixture() {
  const [state, setState] = useState(selectedState);
  const [activeState, setActiveState] = useState<typeof state | null>(null);
  const root = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const selectState = () => setState(selectedState());
    window.addEventListener("hashchange", selectState);
    return () => window.removeEventListener("hashchange", selectState);
  }, []);

  useLayoutEffect(() => {
    const portal = root.current;
    if (!portal) return;
    const previousLocale = useI18nStore.getState();
    useI18nStore.setState({ locale: state.locale, dictionary: state.locale === "ar" ? arabic : english });

    const originalFetch = window.fetch;
    window.fetch = (input, init) => {
      const { pathname } = new URL(input instanceof Request ? input.url : input, location.href);
      if (pathname === "/api/openchamber-account/keys" || pathname === "/api/openchamber-account/keys/refresh") {
        return Promise.resolve(Response.json({ accounts: [] }));
      }
      if (pathname === "/api/openchamber-account/sync/status") {
        return Promise.resolve(Response.json({ configured: false, policy: { accountSync: false, accountSyncSecrets: false }, kinds: {}, status: null }));
      }
      return originalFetch(input, init);
    };

    const observer = new MutationObserver(() => tagPanel(portal));
    observer.observe(portal, { childList: true, subtree: true });
    const prompt = state.props.prompt;
    useAccountKeysPromptStore.setState({
      prompt: prompt && { ...prompt, finish: () => useAccountKeysPromptStore.setState({ prompt: null }) },
    });
    setActiveState(state);

    return () => {
      observer.disconnect();
      window.fetch = originalFetch;
      useAccountKeysPromptStore.setState({ prompt: null });
      useI18nStore.setState({ locale: previousLocale.locale, dictionary: previousLocale.dictionary });
    };
  }, [state]);

  return (
    <I18nProvider>
      <div data-testid={state.id} dir={state.direction} style={{ width: "100vw", maxWidth: state.width, height: "100vh" }}>
        <div id="mobile-overlay-root" ref={root} />
        <PauseClock paused>{activeState === state ? <MobileAccountKeysSheet /> : null}</PauseClock>
      </div>
    </I18nProvider>
  );
}
