import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import { SessionTrustPausedRow } from "@/components/chat/SessionTrustPausedRow";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { getOpenCodeTrustSnapshot, settleOpenCodeTrust, subscribeOpenCodeTrust } from "@/lib/opencodeTrust";
import { opencodeClient } from "@/lib/opencode/client";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { sessionTrustPausedRowLocale, sessionTrustPausedRowStates } from "../../../src/ui/session-trust-paused-row.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of sessionTrustPausedRowStates) {
    const row = root.querySelector(`[data-testid="${id}-frame"] > [role="group"]`);
    row?.setAttribute("data-testid", id);
    row?.querySelector(":scope > svg")?.setAttribute("data-testid", `${id}-icon`);
    row?.querySelector(":scope > span")?.setAttribute("data-testid", `${id}-text`);
    row?.querySelector(":scope > button")?.setAttribute("data-testid", `${id}-action`);
  }
}

export function SessionTrustPausedRowFixture() {
  const [ready, setReady] = useState(false);
  const [runtime] = useState(() => {
    const childStores = new ChildStoreManager();
    const runtimeKey = "trust-fixture";
    return {
      childStores,
      runtimeKey,
      sdk: opencodeClient.getSdkClient(),
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
      currentDirectory: { get: () => "", subscribe: () => () => {} },
    };
  });
  const request = useSyncExternalStore(subscribeOpenCodeTrust, getOpenCodeTrustSnapshot);
  useLayoutEffect(() => {
    const originalFetch = window.fetch;
    const { locale, dictionary } = useI18nStore.getState();
    const targetLocale = new URLSearchParams(location.search).get("locale") === "en" ? "en" : sessionTrustPausedRowLocale;
    let active = true;
    const catalog = targetLocale === "ar" ? import("@/lib/i18n/messages/ar") : import("@/lib/i18n/messages/en");
    void catalog.then(({ dict }) => {
      if (!active) return;
      useI18nStore.setState({ locale: targetLocale, dictionary: dict });
      setReady(true);
    });
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      if (url.pathname !== "/api/opencode/trust") return originalFetch(input, init);
      const directory = url.searchParams.get("directory");
      return Promise.resolve(Response.json({ directory, trusted: false, fingerprint: "fixture", items: [] }));
    };
    return () => {
      active = false;
      void settleOpenCodeTrust("skip");
      window.fetch = originalFetch;
      useI18nStore.setState({ locale, dictionary });
    };
  }, []);

  if (!ready) return null;
  return (
    <SyncRuntimeContext.Provider value={runtime}>
      <I18nProvider>
        <Tagger apply={tag} />
        <div dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {sessionTrustPausedRowStates.map(({ id, width, direction, props }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, position: "relative" }}>
              <SessionTrustPausedRow {...props} />
              {request?.directory === props.directory ? (
                <div data-testid={`${id}-requested`} style={{ position: "absolute", insetInlineStart: 0, top: 0, width: 1, height: 1, pointerEvents: "none" }} />
              ) : null}
            </div>
          ))}
        </div>
      </I18nProvider>
    </SyncRuntimeContext.Provider>
  );
}
