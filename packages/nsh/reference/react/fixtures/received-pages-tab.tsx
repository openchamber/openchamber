import * as React from "react";

import { DedicatedMobileAppProvider } from "@/apps/mobileAppContext";
import { ReceivedPagesTab } from "@/components/chat/sharePages/received/ReceivedPagesTab";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";

import { first, RECEIVED_UNIT, receivedState } from "../../../src/ui/received-pages-tab.states";
import { Tagger } from "./tag";

const state = receivedState(new URLSearchParams(location.search).get("unit"));
const noop = () => undefined;

function Lists() {
  const { t } = useI18n();
  const [shown, setShown] = React.useState(true);
  const tagParts = React.useCallback((root: HTMLElement) => {
    const scope = root.querySelector('[data-received-tab-wrapper]');
    const scroll = scope?.firstElementChild;
    scroll?.setAttribute("data-testid", RECEIVED_UNIT);
    if (!scroll) return;
    const index = new Map((state.pages ?? [first]).map((page) => [page.title ?? t("chat.sharedPage.untitled"), page.receivedId]));
    for (const button of scroll.querySelectorAll("button")) {
      const title = button.querySelector("[title]")?.getAttribute("title");
      const id = title ? index.get(title) : undefined;
      if (id) button.setAttribute("data-testid", `${RECEIVED_UNIT}-list-${id}`);
      else if (button.textContent === t("chat.sharePage.waiting.openChat")) button.setAttribute("data-testid", `${RECEIVED_UNIT}-list-chat`);
      else if (button.textContent === t("chat.sharedPage.retry")) button.setAttribute("data-testid", `${RECEIVED_UNIT}-list-retry`);
    }
  }, [t]);
  return (
    <div className="flex flex-col bg-background" style={{ width: state.width ?? 400, height: 400 }} dir={state.locale === "ar" ? "rtl" : "ltr"}>
      <Tagger apply={tagParts} />
      {state.revisit ? <button type="button" data-testid="received-toggle" onClick={() => setShown((value) => !value)}>Toggle Pages</button> : null}
      <div className="min-h-0 flex-1" data-received-tab-wrapper="">{shown ? <ReceivedPagesTab /> : null}</div>
    </div>
  );
}

export function ReceivedPagesTabFixture() {
  const [ready, setReady] = React.useState(false);
  React.useLayoutEffect(() => {
    const fetch = window.fetch;
    let loaded = false;
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      if (url.pathname === "/api/openchamber/share-pages/waiting") return Promise.resolve(Response.json({ pages: state.waiting ?? [] }));
      if (url.pathname === "/api/openchamber/received-pages") {
        if (state.turnedOff) return Promise.resolve(Response.json({ code: "enterprise_mode", error: "Sharing is turned off" }, { status: 403 }));
        if (state.error && !loaded) {
          loaded = true;
          return Promise.resolve(Response.json({ error: state.error }, { status: 500 }));
        }
        if (state.pages === null && !state.error) return new Promise<Response>(() => undefined);
        return Promise.resolve(Response.json({ pages: state.pages ?? [first] }));
      }
      return fetch.call(window, input, init);
    };
    if (state.locale) void useI18nStore.getState().setLocale(state.locale).then(() => setReady(true));
    else setReady(true);
    return () => { window.fetch = fetch; };
  }, []);
  if (!ready) return null;
  return (
    <I18nProvider><TooltipProvider>
      <DedicatedMobileAppProvider actions={{ openChanges: noop, openFiles: noop, openSourceBoard: noop, openPlan: noop, openReceivedPage: noop }}>
        <Lists />
      </DedicatedMobileAppProvider>
    </TooltipProvider></I18nProvider>
  );
}
