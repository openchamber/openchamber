import { useLayoutEffect, useState } from "react";

import { AccountPage } from "@/components/sections/account/AccountPage";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { Toaster } from "@/components/ui/sonner";
import { formatMessage, useI18nStore, type I18nKey } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { accountActions, useOpenChamberAccountStore } from "@/stores/useOpenChamberAccountStore";

import { accountKeys, accountPageStates, flow, pixel, syncStatus, type AccountCase } from "../../../src/ui/account-page.states";
import { LogoProviders } from "./openchamber-logo";

function installAccount(state: AccountCase) {
  const originalFetch = window.fetch;
  const originalOpen = window.open;
  let status = state.status;
  window.open = () => null;
  window.fetch = async (input, init) => {
    const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
    const method = input instanceof Request ? input.method : init?.method;
    if (!path.startsWith("/api/openchamber-account/")) {
      return path.startsWith("/api/") ? Response.json({}, { status: 404 }) : originalFetch(input, init);
    }
    if (path.endsWith("/sync/status")) return Response.json(syncStatus);
    if (path.endsWith("/keys") || path.endsWith("/keys/refresh")) return Response.json({ accounts: accountKeys });
    if (path.endsWith("/avatar")) return new Response(Uint8Array.from(atob(pixel), (byte) => byte.charCodeAt(0)), { headers: { "content-type": "image/png" } });
    if (path.endsWith("/sign-in")) {
      if (method === "DELETE") {
        if (state.variant === "cancelling") return new Promise(() => {});
        if (status?.available) status = { ...status, signIn: null };
        return Response.json({});
      }
      if (state.variant === "starting") return new Promise(() => {});
      if (status?.available) status = { ...status, signIn: flow };
      return Response.json(flow);
    }
    const signOut = /\/accounts\/([^/]+)\/sign-out$/.exec(path);
    if (signOut) {
      if (state.variant === "signing-out") return new Promise(() => {});
      if (status?.available) status = { ...status, accounts: status.accounts.filter(({ id }) => id !== decodeURIComponent(signOut[1])) };
      return Response.json({ revoked: state.variant !== "offline" });
    }
    if (path.endsWith("/refresh") || path.endsWith("/status")) {
      if (status) return Response.json(status);
      return state.variant === "failure" ? Response.json({ error: "Offline" }, { status: 503 }) : new Promise(() => {});
    }
    return Response.json({}, { status: 404 });
  };
  return () => {
    window.fetch = originalFetch;
    window.open = originalOpen;
  };
}

const mark = (node: Element | null | undefined, id: string) => node?.setAttribute("data-testid", id);

function tag(id: string, state: AccountCase) {
  const root = document.querySelector(`[data-testid="${id}"]`);
  if (!root) return;
  const message = (key: I18nKey) => formatMessage(useI18nStore.getState().dictionary, key);
  const buttons = [...root.querySelectorAll("button")];
  const all = (key: I18nKey) => buttons.filter((button) => button.textContent?.trim() === message(key));
  for (const [suffix, key] of [
    ["signin", "settings.account.actions.signIn"],
    ["add", "settings.account.actions.addAccount"],
    ["delete-account", "settings.account.actions.deleteAccount"],
    ["machines", "settings.account.machines.settingsLink"],
    ["flow-open", "settings.account.actions.openBrowser"],
    ["flow-cancel", "settings.common.actions.cancel"],
  ] as const) mark(all(key)[0], `${id}-${suffix}`);
  if (state.status?.available) {
    const ids = state.status.accounts.map((account) => account.id);
    for (const [suffix, key] of [
      ["signout", "settings.account.actions.signOut"],
      ["manage", "settings.account.actions.manage"],
      ["devices", "settings.account.machines.manageDevices"],
    ] as const) all(key).forEach((button, index) => mark(button, `${id}-account-${ids[index]}-${suffix}`));
  }
  const footer = document.querySelector('[role="dialog"] [data-slot="dialog-footer"]');
  mark(footer?.parentElement, `${id}-confirm-popup`);
  mark(footer?.querySelector("button:first-child"), `${id}-confirm-decline`);
  mark(footer?.querySelector("button:last-child"), `${id}-confirm-action`);
}

function Fixture({ state }: { state: AccountCase }) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const before = useOpenChamberAccountStore.getState();
    const language = useI18nStore.getState();
    const capacitor = Object.getOwnPropertyDescriptor(window, "Capacitor");
    const restore = installAccount(state);
    useOpenChamberAccountStore.setState({ status: state.status, loadFailed: state.variant === "failure" });
    if (state.variant === "translated") useI18nStore.setState({ locale: "ar", dictionary: arabic });
    if (state.variant === "phone") {
      void accountActions.load();
      Object.assign(window, { Capacitor: { isNativePlatform: () => true } });
    }
    setReady(true);
    const observer = new MutationObserver(() => tag(state.id, state));
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      restore();
      if (capacitor) Object.defineProperty(window, "Capacitor", capacitor);
      else Reflect.deleteProperty(window, "Capacitor");
      useOpenChamberAccountStore.setState(before);
      if (state.variant === "translated") useI18nStore.setState(language);
    };
  }, [state]);
  return (
    <LogoProviders>
      <div className="flex h-dvh w-fit flex-col bg-background p-4" data-testid="fixture">
        <div ref={setFrame} className="flex min-h-0 flex-1 flex-col" data-testid={`${state.id}-frame`} dir={state.variant === "translated" ? "rtl" : "ltr"} style={{ width: state.width }}>
          <div className="min-h-0 flex-1" data-testid={state.id}>
            {ready && frame ? <OverlayContainerContext.Provider value={frame}><AccountPage /></OverlayContainerContext.Provider> : null}
          </div>
        </div>
      </div>
      <Toaster />
    </LogoProviders>
  );
}

export function AccountPageFixture() {
  return <Fixture state={accountPageStates[0]} />;
}

export const accountPageFixtures = accountPageStates.slice(1).map((state) => [state.id, () => <Fixture state={state} />] as const);
