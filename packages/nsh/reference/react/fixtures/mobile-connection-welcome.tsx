import { useLayoutEffect, useState } from "react";

import { MobileConnectionWelcome } from "@/apps/MobileConnectionWelcome";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/ar";

import { mobileConnectionWelcomeLocale, mobileConnectionWelcomeStates } from "../../../src/ui/mobile-connection-welcome.states";
import { Tagger } from "./tag";

const connectionStorageKey = "openchamber.mobile.connections.v1";

function tagPanel(root: HTMLElement) {
  const overlay = root.querySelector('#mobile-overlay-root > [role="dialog"]');
  const sheet = overlay?.firstElementChild;
  const header = sheet?.firstElementChild;
  overlay?.setAttribute("data-testid", "panel-overlay");
  sheet?.setAttribute("data-testid", "panel-sheet");
  header?.setAttribute("data-testid", "panel-header");
  header?.querySelector("h2")?.setAttribute("data-testid", "panel-title");
  header?.querySelector("button")?.setAttribute("data-testid", "panel-close");
  header?.nextElementSibling?.setAttribute("data-testid", "panel-content");
}

export function MobileConnectionWelcomeFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    const savedConnections = localStorage.getItem(connectionStorageKey);
    localStorage.removeItem(connectionStorageKey);
    useI18nStore.setState({ locale: mobileConnectionWelcomeLocale, dictionary: dict });
    setReady(true);
    return () => {
      if (savedConnections === null) localStorage.removeItem(connectionStorageKey);
      else localStorage.setItem(connectionStorageKey, savedConnections);
      useI18nStore.setState({ locale, dictionary });
    };
  }, []);
  if (!ready) return null;

  const selected = new URLSearchParams(location.search).get("state") ?? location.hash.slice(1);
  const states = mobileConnectionWelcomeStates.filter(({ id }) => !selected || id === selected);
  return (
    <I18nProvider>
      <div id="mobile-overlay-root" />
      <Tagger apply={tagPanel} />
      <div dir="ltr" style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
        {states.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={id} className="shrink-0 bg-background" style={{ width, height: "100dvh" }}>
            <MobileConnectionWelcome {...props} onConnected={() => undefined} />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
