import { useLayoutEffect } from "react";

import { ExtensionWaitStrip } from "@/components/chat/ExtensionWaitStrip";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/fr";
import { useExtensionWaitsStore } from "@/sync/extension-waits";

import { extensionWaitStripLocale, extensionWaitStripStates, fixtureWaits } from "../../../src/ui/extension-wait-strip.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of extensionWaitStripStates) {
    const strip = root.querySelector(`[data-testid="${id}-frame"] [role="status"]`);
    strip?.setAttribute("data-testid", id);
    strip?.querySelector("button")?.setAttribute("data-testid", `${id}-stop`);
  }
  const errorID = "extension-wait-strip-stop-error";
  const error = root.querySelector("[data-sonner-toast][data-type=error]");
  error?.setAttribute("data-testid", errorID);
  error?.querySelector("[data-icon]")?.setAttribute("data-testid", `${errorID}-icon`);
  error?.querySelector("[data-title]")?.setAttribute("data-testid", `${errorID}-title`);
  error?.querySelector("[data-button]")?.setAttribute("data-testid", `${errorID}-action`);
  error?.querySelector("[data-close-button]")?.setAttribute("data-testid", `${errorID}-close`);
}

export function ExtensionWaitStripFixture() {
  useLayoutEffect(() => {
    const previous = useI18nStore.getState();
    const previousWaits = useExtensionWaitsStore.getState().bySession;
    const bySession = fixtureWaits(Date.now());
    useI18nStore.setState({ locale: extensionWaitStripLocale, dictionary: dict });
    useExtensionWaitsStore.setState({ bySession });

    const fetch = globalThis.fetch;
    globalThis.fetch = (input, init) => {
      const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
      if (init?.method === "DELETE" && path.startsWith("/api/extension-waits/sessions/")) {
        return Promise.resolve(new Response(null, { status: path.endsWith("/extension") ? 503 : 204 }));
      }
      if (path === "/api/extension-waits") return Promise.resolve(new Response(null, { status: 503 }));
      return fetch(input, init);
    };
    return () => {
      globalThis.fetch = fetch;
      useExtensionWaitsStore.setState({ bySession: previousWaits });
      useI18nStore.setState({ locale: previous.locale, dictionary: previous.dictionary });
    };
  }, []);

  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {extensionWaitStripStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <ExtensionWaitStrip {...props} />
          </div>
        ))}
        <Toaster />
      </div>
    </I18nProvider>
  );
}
