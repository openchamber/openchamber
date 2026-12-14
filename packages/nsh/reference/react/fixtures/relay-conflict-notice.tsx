import { useEffect, useRef, useState } from "react";

import { RelayConflictNotice } from "@/components/sections/remote-instances/RelayConflictNotice";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider, useI18nStore } from "@/lib/i18n";

import { fixtureClientAuth, RELAY_NOTICE_LOCALE, relayConflictNoticeStates } from "../../../src/ui/relay-conflict-notice.states";
import { Tagger } from "./tag";

export function RelayConflictNoticeFixture() {
  const locale = useI18nStore((state) => state.locale);
  const [fixtures] = useState(() => relayConflictNoticeStates.map((state) => ({ ...state, clientAuth: fixtureClientAuth(state) })));
  const [portal, setPortal] = useState<HTMLDivElement | null>(null);
  const active = useRef<string | null>(null);
  useEffect(() => {
    void useI18nStore.getState().setLocale(RELAY_NOTICE_LOCALE);
  }, []);

  const tag = (root: HTMLElement) => {
    for (const { id } of fixtures) {
      const notice = root.querySelector(`[data-testid="${id}-frame"] > div`);
      notice?.setAttribute("data-testid", id);
      notice?.querySelector("svg")?.setAttribute("data-testid", `${id}-icon`);
      notice?.querySelector("button")?.setAttribute("data-testid", `${id}-action`);
    }
    const popup = portal?.querySelector('[data-slot="dialog-content"]');
    if (popup && active.current) {
      const id = `${active.current}-confirm`;
      popup.setAttribute("data-testid", `${id}-popup`);
      for (const [slot, part] of [["header", "header"], ["title", "title"], ["description", "message"], ["footer", "footer"]]) {
        popup.querySelector(`[data-slot="dialog-${slot}"]`)?.setAttribute("data-testid", `${id}-${part}`);
      }
      const buttons = popup.querySelectorAll('[data-slot="dialog-footer"] button');
      buttons[0]?.setAttribute("data-testid", `${id}-decline`);
      buttons[1]?.setAttribute("data-testid", `${id}-action`);
    }
    const feedback = root.querySelector("[data-sonner-toast]");
    feedback?.setAttribute("data-testid", "relay-conflict-notice-feedback");
    for (const part of ["icon", "title"] as const) {
      feedback?.querySelector(`[data-${part}]`)?.setAttribute("data-testid", `relay-conflict-notice-feedback-${part}`);
    }
    feedback?.querySelector("[data-button]")?.setAttribute("data-testid", "relay-conflict-notice-feedback-action");
    feedback?.querySelector("[data-close-button]")?.setAttribute("data-testid", "relay-conflict-notice-feedback-close");
  };

  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div ref={setPortal} style={{ display: "contents" }} />
      <OverlayContainerContext.Provider value={portal}>
        {portal && locale === RELAY_NOTICE_LOCALE ? (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
            {fixtures.map(({ id, width, direction, clientAuth }) => (
              <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }} onClickCapture={() => { active.current = id; }}>
                <RelayConflictNotice clientAuth={clientAuth} />
              </div>
            ))}
          </div>
        ) : null}
      </OverlayContainerContext.Provider>
      <Toaster />
    </I18nProvider>
  );
}
