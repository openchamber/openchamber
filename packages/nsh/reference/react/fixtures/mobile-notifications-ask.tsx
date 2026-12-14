import { useLayoutEffect, useState } from "react";

import { MobileNotificationsAsk } from "@/apps/MobileNotificationsAsk";
import { setNotificationsAsk } from "@/lib/account/phoneNotifications";
import { I18nProvider, useI18nStore } from "@/lib/i18n";

import { mobileNotificationsAskState, mobileNotificationsAskStates } from "../../../src/ui/mobile-notifications-ask.states";
import { Tagger } from "./tag";

export function MobileNotificationsAskFixture() {
  const params = new URLSearchParams(location.search);
  const state = mobileNotificationsAskState(params.get("state") ?? (location.hash.slice(1) || params.get("unit")));
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const bridge = {
      PluginHeaders: [{
        name: "PushNotifications",
        methods: ["checkPermissions", "requestPermissions"].map((name) => ({ name, rtype: "promise" })),
      }],
      nativePromise: (_plugin: string, method: string) => {
        if (state.permission === "error") return Promise.reject(new Error("Permission unavailable"));
        if (method === "checkPermissions") return Promise.resolve({ receive: "prompt" });
        if (state.permission === "pending") return new Promise(() => {});
        return Promise.resolve({ receive: state.permission === "on" ? "granted" : "denied" });
      },
    };
    const browser: Window & { Capacitor?: Partial<typeof bridge> } = window;
    Object.assign(browser.Capacitor ??= {}, bridge);

    let active = true;
    setNotificationsAsk(state.props.ask);
    void useI18nStore.getState().setLocale(state.locale).then(() => {
      if (active) setReady(true);
    });
    return () => {
      active = false;
      setNotificationsAsk(null);
    };
  }, [state]);

  return (
    <I18nProvider>
      <div
        data-testid={`${state.id}-frame`}
        dir={state.direction}
        className="bg-background"
        style={{ width: "100vw", height: "100vh" }}
      >
        <div id="mobile-overlay-root" />
        {ready ? <MobileNotificationsAsk /> : null}
      </div>
      <Tagger apply={(root) => {
        const overlay = root.querySelector('#mobile-overlay-root > [role="dialog"]');
        const sheet = overlay?.firstElementChild;
        if (!overlay || !sheet) return;
        const [header, content, footer] = Array.from(sheet.children);
        const [description, warning] = Array.from(content.querySelectorAll("p"));
        const [notNow, turnOn] = Array.from(footer.querySelectorAll("button"));
        overlay.setAttribute("data-testid", "panel-overlay");
        sheet.setAttribute("data-testid", "panel-sheet");
        header.setAttribute("data-testid", "panel-header");
        header.querySelector("h2")?.setAttribute("data-testid", "panel-title");
        header.querySelector("button")?.setAttribute("data-testid", "panel-close");
        content.setAttribute("data-testid", "panel-content");
        footer.setAttribute("data-testid", "panel-footer");
        description?.setAttribute("data-testid", `${state.id}-description`);
        warning?.setAttribute("data-testid", `${state.id}-warning`);
        notNow?.setAttribute("data-testid", `${state.id}-not-now`);
        turnOn?.setAttribute("data-testid", `${state.id}-turn-on`);
      }} />
    </I18nProvider>
  );
}

export const mobileNotificationsAskFixtures = mobileNotificationsAskStates.map(
  ({ id }) => [id, MobileNotificationsAskFixture] as const,
);
