import * as React from "react";

import { AuthShell, SessionAuthGate } from "@/components/auth/SessionAuthGate";
import { I18nProvider } from "@/lib/i18n";
import { useDirectoryStore } from "@/stores/useDirectoryStore";

import { AUTH_CONTENT, AUTH_FRAME_HEIGHT, AUTH_FRAME_WIDTH, authID, SESSION_AUTH_STATES } from "../../../src/ui/session-auth-gate.states";
import type { AuthStateKind } from "../../../src/ui/session-auth-gate.states";
import { Tagger } from "./tag";

const waiting = new Promise<Response>(() => undefined);

function status(kind: AuthStateKind | undefined): Promise<Response> {
  if (kind === "pending" || kind === "home") return waiting;
  if (kind === "error") return Promise.reject(new Error("Fixture connection is down"));
  if (kind === "tunnel") return Promise.resolve(Response.json({ tunnelLocked: true }, { status: 401 }));
  if (kind === "rate-default") return Promise.resolve(Response.json({}, { status: 429 }));
  if (kind === "rate-multiple") return Promise.resolve(Response.json({ retryAfter: 121 }, { status: 429 }));
  if (kind === "ready" || kind === "expired") return Promise.resolve(Response.json({}));
  return Promise.resolve(Response.json({}, { status: 401 }));
}

function tag(root: HTMLElement) {
  for (const { kind } of SESSION_AUTH_STATES) {
    const id = authID(kind);
    const frame = root.querySelector(`[data-testid="${id}"]`);
    const password = frame?.querySelector('input[type="password"]');
    password?.setAttribute("data-testid", `${id}-password`);
    frame?.querySelector('button[type="submit"]')?.setAttribute("data-testid", `${id}-unlock`);
    frame?.querySelector('[role="checkbox"]')?.setAttribute("data-testid", `${id}-trust-device`);
    frame?.querySelector("#oc-ui-auth-error")?.setAttribute("data-testid", `${id}-password-error`);
    const buttons = frame?.querySelectorAll("form button[type=button]");
    if (kind === "passkey-use") buttons?.[0]?.setAttribute("data-testid", `${id}-passkey`);
    if (kind === "passkey-use" || kind === "passkey-setup") buttons?.[buttons.length - 1]?.setAttribute("data-testid", `${id}-add-passkey`);
    if (kind.startsWith("rate") || kind === "error") frame?.querySelector("button")?.setAttribute("data-testid", `${id}-retry`);
  }
}

export function AuthShellFixture() {
  const [installed, setInstalled] = React.useState(false);
  React.useLayoutEffect(() => {
    const previousFetch = window.fetch;
    const previousHome = useDirectoryStore.getState().isHomeReady;
    const states = SESSION_AUTH_STATES.filter(({ kind }) => kind !== "shell");
    let requests = 0;
    let passkeys = 0;
    useDirectoryStore.setState({ isHomeReady: true });
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href);
      if (url.pathname === "/auth/passkey/status") {
        const mode = states[passkeys++]?.kind;
        return Promise.resolve(Response.json({ enabled: mode === "passkey-setup" || mode === "passkey-use", hasPasskeys: mode === "passkey-use" }));
      }
      if (url.pathname === "/auth/session") {
        if ((init?.method ?? (input instanceof Request ? input.method : "GET")) === "POST") {
          return Promise.resolve(Response.json({}, { status: 401 }));
        }
        return status(states[requests++]?.kind ?? "error");
      }
      if (url.pathname.startsWith("/auth/")) return Promise.resolve(Response.json({}, { status: 404 }));
      return previousFetch(input, init);
    };
    setInstalled(true);
    return () => {
      window.fetch = previousFetch;
      useDirectoryStore.setState({ isHomeReady: previousHome });
    };
  }, []);
  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <style>{'.auth-gate-fixture > div > div { min-height: 100%; }'}</style>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {installed ? SESSION_AUTH_STATES.map(({ kind, direction, width }) => (
          <div key={kind} className="auth-gate-fixture" data-testid={`${authID(kind)}-frame`} dir={direction} style={{ width: width ?? AUTH_FRAME_WIDTH, height: AUTH_FRAME_HEIGHT }}>
            <div data-testid={authID(kind)} style={{ height: "100%" }}>
              {kind === "shell" ? <AuthShell>{AUTH_CONTENT}</AuthShell> : <SessionAuthGate><span>{AUTH_CONTENT}</span></SessionAuthGate>}
            </div>
          </div>
        )) : null}
      </div>
    </I18nProvider>
  );
}
