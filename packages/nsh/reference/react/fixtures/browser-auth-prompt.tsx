import { useEffect, useLayoutEffect, useState } from "react";

import { BrowserAuthPrompt } from "@/components/browser/BrowserAuthPrompt";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/ar";

import { authFixtureHeight, authFixtureLocale, browserAuthPromptStates, type BrowserAuthPromptState } from "../../../src/ui/browser-auth-prompt.states";
import { Tagger } from "./tag";

const parts = [
  ["dialog", "form"],
  ["title", "h2"],
  ["retry", "[role=alert]"],
  ["username-label", "label:has(input[autocomplete=username])"],
  ["password-label", "label:has(input[type=password])"],
  ["username", "input[autocomplete=username]"],
  ["password", "input[type=password]"],
  ["cancel", "button[type=button]"],
  ["sign-in", "button[type=submit]"],
] as const;

function tagDialogs(root: HTMLElement) {
  for (const { id } of browserAuthPromptStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const backdrop = frame?.firstElementChild;
    backdrop?.setAttribute("data-testid", id);
    for (const [part, selector] of parts) {
      frame?.querySelector(selector)?.setAttribute("data-testid", `${id}-${part}`);
    }
  }
}

function Frame({ state }: { state: BrowserAuthPromptState }) {
  const { id, width, direction, props: { request } } = state;
  const [webview] = useState(() => Object.assign(document.createElement("div"), {
    getWebContentsId: () => request?.webContentsId ?? 1,
  }));
  useEffect(() => {
    if (request) window.dispatchEvent(new CustomEvent("openchamber:browser-panel-auth-request", { detail: request }));
  }, [request]);
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ position: "relative", flexShrink: 0, width, height: authFixtureHeight }}>
      <BrowserAuthPrompt webview={webview} />
    </div>
  );
}

export function BrowserAuthPromptFixture() {
  useLayoutEffect(() => {
    useI18nStore.setState({ locale: authFixtureLocale, dictionary: dict });
    const previous = Object.getOwnPropertyDescriptor(window, "__OPENCHAMBER_DESKTOP__");
    Object.defineProperty(window, "__OPENCHAMBER_DESKTOP__", {
      configurable: true,
      value: { invoke: async () => ({ answered: true }) },
    });
    return () => {
      if (previous) Object.defineProperty(window, "__OPENCHAMBER_DESKTOP__", previous);
      else Reflect.deleteProperty(window, "__OPENCHAMBER_DESKTOP__");
    };
  }, []);

  const requested = new URLSearchParams(location.search).get("state");
  const selected = browserAuthPromptStates.find(({ id }) => id === requested);
  const states = selected ? [selected] : browserAuthPromptStates;

  return (
    <I18nProvider>
      <Tagger apply={tagDialogs} />
      <div dir="ltr" className="bg-background text-foreground" style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {states.map((state) => <Frame key={state.id} state={state} />)}
      </div>
    </I18nProvider>
  );
}
