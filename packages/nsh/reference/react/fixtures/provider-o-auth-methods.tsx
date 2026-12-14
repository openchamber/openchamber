import { useState } from "react";

import { ProviderOAuthMethods } from "@/components/sections/providers/ProviderOAuthMethods";
import { I18nProvider } from "@/lib/i18n";

import {
  ATTEMPT_TIME,
  autoAttempt,
  codeAttempt,
  FAILED_MESSAGE,
  failingAttempt,
  OAUTH_INTEGRATION,
  providerOAuthMethodsStates,
} from "../../../src/ui/provider-o-auth-methods.states";
import { Tagger } from "./tag";

const location = { directory: "/fixture" };
const jsonResponse = (text: string) => new Response(text, { status: 200, headers: { "content-type": "application/json" } });

function installFetch() {
  const original = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    if (!url.pathname.includes("/api/integration/")) return original(input, init);
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (url.pathname.endsWith("/connect/external")) return new Promise<Response>(() => undefined);
    if (method === "POST" && url.pathname.endsWith("/connect/oauth")) {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (body.methodID === "pending") return new Promise<Response>(() => undefined);
      if (body.methodID === "code") return jsonResponse(JSON.stringify({ location, data: codeAttempt }));
      if (body.methodID === "fail") return jsonResponse(JSON.stringify({ location, data: failingAttempt }));
      return jsonResponse(JSON.stringify({ location, data: autoAttempt }));
    }
    if (method === "GET") {
      return url.pathname.endsWith(failingAttempt.attemptID)
        ? jsonResponse(JSON.stringify({ location, data: { status: "failed", message: FAILED_MESSAGE, time: ATTEMPT_TIME } }))
        : jsonResponse(JSON.stringify({ location, data: { status: "pending", time: ATTEMPT_TIME } }));
    }
    return new Response(null, { status: 204 });
  };
}

const noop = () => undefined;

const tag = (root: HTMLElement) => {
  for (const state of providerOAuthMethodsStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    const top = frame?.firstElementChild;
    if (!top) continue;
    top.setAttribute("data-testid", state.id);
    Array.from(top.children).forEach((block, index) => {
      const method = state.methods[index];
      if (!method) return;
      const set = (element: Element | null | undefined, part: string) => element?.setAttribute("data-testid", `${state.id}-${method.id}-${part}`);
      block.setAttribute("data-testid", `${state.id}-${method.id}`);
      const buttonNamed = (text: string) => Array.from(block.querySelectorAll("button")).find((button) => button.textContent?.trim() === text);
      set(buttonNamed("Connect") ?? buttonNamed(state.connectLabel ?? "Connect"), "connect");
      set(buttonNamed("Continue"), "continue");
      set(buttonNamed("Try again"), "try-again");
      set(buttonNamed("Complete"), state.methods[index]?.id === "code" ? "code-complete" : "redirect-complete");
      set(buttonNamed("Copy code"), `${method.id === "code" ? "code" : "waiting"}-copy-code`);
      set(buttonNamed("Open"), `${method.id === "code" ? "code" : "waiting"}-open`);
      set(buttonNamed("Copy"), `${method.id === "code" ? "code" : "waiting"}-copy-link`);
      const failed = Array.from(block.querySelectorAll("p")).find((p) => p.textContent === FAILED_MESSAGE);
      set(failed, "failed-message");
    });
  }
};

export function ProviderOAuthMethodsFixture() {
  useState(() => {
    installFetch();
    return true;
  });
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {providerOAuthMethodsStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
            <ProviderOAuthMethods
              integrationId={OAUTH_INTEGRATION}
              methods={state.methods}
              onConnected={noop}
              autoStart={state.autoStart}
              showMethodLabels={state.showMethodLabels}
              showStartButton={state.showStartButton}
              connectLabel={state.connectLabel}
              onCancel={state.cancellable ? noop : undefined}
            />
          </div>
        ))}
      </div>
      <Tagger apply={tag} />
    </I18nProvider>
  );
}
