import { useEffect, useLayoutEffect, useState } from "react";

import { AccountConsentPrompt } from "@/components/sections/machines/AccountConsentPrompt";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider, useI18nStore } from "@/lib/i18n";

import { accountConsentPromptState } from "../../../src/ui/account-consent-prompt.states";
import type { AccountConsentPromptState } from "../../../src/ui/account-consent-prompt.states";

const consentPath = "/api/openchamber/node/account-consent";

function selectedState() {
  const params = new URLSearchParams(location.search);
  return accountConsentPromptState(location.hash.slice(1) || params.get("state") || params.get("unit") || undefined);
}

function ConsentFrame({ state }: { state: AccountConsentPromptState }) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [installed, setInstalled] = useState(false);
  const locale = useI18nStore((value) => value.locale);

  useLayoutEffect(() => {
    const original = window.fetch;
    const previousSurface = window.__OPENCHAMBER_SURFACE__;
    const previousLocale = useI18nStore.getState().locale;
    window.__OPENCHAMBER_SURFACE__ = state.bottomSheet ? "mobile" : "desktop";
    let current = state.props.current;
    let remainingFailures = state.props.failed ? 1 : 0;
    window.fetch = (input, init) => {
      const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
      if (path === consentPath) {
        return Promise.resolve(Response.json({ requests: current ? [current] : [] }));
      }
      if (path.startsWith(`${consentPath}/`)) {
        if (!current || path !== `${consentPath}/${encodeURIComponent(current.id)}` || init?.method !== "POST") {
          return Promise.resolve(new Response(null, { status: 404 }));
        }
        if (remainingFailures > 0) {
          remainingFailures -= 1;
          return Promise.resolve(Response.json({ error: "Fixture rejected the answer" }, { status: 503 }));
        }
        if (state.afterAnswer === "close") {
          current = null;
          return Promise.resolve(Response.json({ ok: true }));
        }
        return new Promise<Response>(() => {});
      }
      return original(input, init);
    };
    setInstalled(true);
    void useI18nStore.getState().setLocale(state.locale);
    return () => {
      window.fetch = original;
      window.__OPENCHAMBER_SURFACE__ = previousSurface;
      void useI18nStore.getState().setLocale(previousLocale);
    };
  }, [state]);

  useLayoutEffect(() => {
    if (!frame) return;
    let primed = false;
    const tag = (element: Element | null | undefined, part?: string) => {
      if (element) element.setAttribute("data-testid", part ? `${state.id}-${part}` : state.id);
    };
    const update = () => {
      const popup = frame.querySelector('[data-slot="dialog-content"]');
      if (!popup) return;
      const status = popup.querySelector('[role="status"]');
      const [decline, allow] = popup.querySelectorAll<HTMLButtonElement>('[data-slot="dialog-footer"] button');
      if (!primed && (state.props.answering != null || state.props.failed)) {
        primed = true;
        (state.props.answering === true ? allow : decline)?.click();
        return;
      }
      const declineSpinner = decline?.querySelector("[data-spinner]");
      const allowSpinner = allow?.querySelector("[data-spinner]");
      if (state.props.failed && !status?.textContent) return;
      if (state.props.answering === true && !allowSpinner) return;
      if (state.props.answering === false && !declineSpinner) return;
      tag(frame, "frame");
      tag(frame.querySelector('[data-slot="dialog-overlay"]'), "backdrop");
      tag(popup);
      tag(popup.querySelector('[data-slot="dialog-header"]'), "header");
      tag(popup.querySelector('[data-slot="dialog-title"]'), "title");
      tag(popup.querySelector('[data-slot="dialog-description"]'), "description");
      tag(status, "status");
      tag(popup.querySelector('[data-slot="dialog-footer"]'), "footer");
      tag(decline, "decline");
      tag(allow, "allow");
      tag(declineSpinner, "decline-spinner");
      tag(allowSpinner, "allow-spinner");
    };
    const observer = new MutationObserver(update);
    observer.observe(frame, { childList: true, subtree: true });
    update();
    return () => observer.disconnect();
  }, [frame, state]);

  return (
    <div
      ref={setFrame}
      data-testid={state.props.current ? undefined : `${state.id}-frame`}
      dir={state.direction}
      className="bg-background text-foreground"
      style={{ position: "relative", transform: "translateZ(0)", overflow: "hidden", width: "100vw", height: "100vh" }}
    >
      {installed && frame && locale === state.locale ? (
        <I18nProvider>
          <OverlayContainerContext.Provider value={frame}>
            <AccountConsentPrompt />
          </OverlayContainerContext.Provider>
        </I18nProvider>
      ) : null}
    </div>
  );
}

export function AccountConsentPromptFixture() {
  const [state, setState] = useState(selectedState);
  useEffect(() => {
    const select = () => setState(selectedState());
    window.addEventListener("hashchange", select);
    return () => window.removeEventListener("hashchange", select);
  }, []);
  return <ConsentFrame key={state.id} state={state} />;
}
