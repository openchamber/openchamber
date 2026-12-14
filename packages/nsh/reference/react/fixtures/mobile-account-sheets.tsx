import { useLayoutEffect, useRef, useState } from "react";

import { MobileAccountSheets } from "@/apps/MobileAccountSheets";
import { useAccountKeysPromptStore } from "@/lib/account/accountKeysPrompt";
import { setNotificationsAsk, useNotificationsAsk } from "@/lib/account/phoneNotifications";
import { getLocaleDirection, I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import {
  mobileAccountSheetsIds as ids,
  mobileAccountSheetsStates as states,
} from "../../../src/ui/mobile-account-sheets.states";
import type { MobileAccountSheetsState } from "../../../src/ui/mobile-account-sheets.states";

type Permission = MobileAccountSheetsState["permission"];
type PermissionStatus = { receive: "granted" | "denied" | "prompt" };
type BridgeOptions = Record<string, string | boolean | number>;
type PushBridge = {
  PluginHeaders?: { name: string; methods: { name: string; rtype: "promise" }[] }[];
  nativePromise?: (plugin: string, method: string, options: BridgeOptions) => Promise<PermissionStatus | undefined>;
};

function installFixtureBackends(permission: () => Permission) {
  const browser: Window & { Capacitor?: PushBridge } = window;
  const bridge = browser.Capacitor ??= {};
  const headers = bridge.PluginHeaders;
  const nativePromise = bridge.nativePromise;
  bridge.PluginHeaders = [
    ...(headers ?? []),
    {
      name: "PushNotifications",
      methods: [
        { name: "checkPermissions", rtype: "promise" },
        { name: "requestPermissions", rtype: "promise" },
      ],
    },
  ];
  bridge.nativePromise = async (plugin, method, options) => {
    if (plugin !== "PushNotifications") return nativePromise?.(plugin, method, options);
    if (method === "checkPermissions") return { receive: "prompt" };
    const result = permission();
    if (result === "pending") return new Promise(() => {});
    if (result === "error") throw new Error("Permission service unavailable");
    return { receive: result === "on" ? "granted" : "denied" };
  };

  const fetch = window.fetch;
  window.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.includes("/api/openchamber-account/")) {
      return Promise.resolve(Response.json({ code: "not_launched" }, { status: 503 }));
    }
    return fetch(input, init);
  };
  return () => {
    bridge.PluginHeaders = headers;
    bridge.nativePromise = nativePromise;
    window.fetch = fetch;
  };
}

function AccountSheetsStates() {
  const { t, locale } = useI18n();
  const [ready, setReady] = useState(false);
  const prompt = useAccountKeysPromptStore((state) => state.prompt);
  const ask = useNotificationsAsk();
  const overlay = useRef<HTMLDivElement>(null);
  const permission = useRef<Permission>(undefined);

  useLayoutEffect(() => {
    const restore = installFixtureBackends(() => permission.current);
    setReady(true);
    return restore;
  }, []);
  useLayoutEffect(() => {
    const root = overlay.current;
    if (!root) return;
    const tagDialogs = () => {
      for (const dialog of root.querySelectorAll<HTMLElement>('[role="dialog"]')) {
        const notifications = dialog.getAttribute("aria-label") === t("mobile.account.notificationsAsk.title");
        dialog.dataset.testid = notifications ? ids.notifications : ids.keys;
        const close = dialog.querySelector("header button, h2 + button");
        close?.setAttribute("data-testid", "panel-close");
        if (!notifications) continue;
        for (const button of dialog.querySelectorAll("button")) {
          if (button.textContent === t("mobile.account.notificationsAsk.turnOn")) button.dataset.testid = ids.turnOn;
          if (button.textContent === t("mobile.account.notificationsAsk.notNow")) button.dataset.testid = ids.notNow;
        }
      }
    };
    tagDialogs();
    const observer = new MutationObserver(tagDialogs);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [t]);

  const open = async (state: MobileAccountSheetsState) => {
    if (locale !== state.locale && !(await useI18nStore.getState().setLocale(state.locale))) return;
    permission.current = state.permission;
    const need = state.keys;
    useAccountKeysPromptStore.setState({
      prompt: need ? {
        accountId: "fixture-account",
        need,
        finish: () => useAccountKeysPromptStore.setState({ prompt: null }),
      } : null,
    });
    setNotificationsAsk(state.notifications ? { blocked: state.notifications === "blocked" } : null);
  };

  return (
    <div dir={getLocaleDirection(locale)} className="flex w-[452px] max-w-[100vw] flex-col gap-3 bg-background p-4 text-foreground">
      {states.map((state) => (
        <button
          key={state.id}
          data-testid={state.id}
          type="button"
          className="h-8 w-full shrink-0 self-start rounded-md bg-muted/30 px-2 text-start text-[16px] leading-[24px]"
          style={{ maxWidth: state.width }}
          onClick={() => void open(state)}
        >
          {state.label}
        </button>
      ))}
      {!prompt && !ask ? <div data-testid={ids.closed} className="h-px w-px" /> : null}
      {ask?.blocked ? <div data-testid={ids.blocked} className="h-px w-px" /> : null}
      <div id="mobile-overlay-root" ref={overlay} className="contents" />
      {ready ? <MobileAccountSheets /> : null}
    </div>
  );
}

export function MobileAccountSheetsFixture() {
  return <I18nProvider><AccountSheetsStates /></I18nProvider>;
}
