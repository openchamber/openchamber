import { useLayoutEffect, useRef, useState } from "react";

import { QuotaCredentials } from "@/components/sections/usage/QuotaCredentials";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider, useI18nStore } from "@/lib/i18n";

import { quotaCredentialsFixtureReply, quotaCredentialsFixtureWidth, quotaCredentialsReadPath, quotaCredentialsStates } from "../../../src/ui/quota-credentials.states";
import type { QuotaCredentialsState } from "../../../src/ui/quota-credentials.states";
import { Tagger } from "./tag";

const params = new URLSearchParams(location.search);
const selected = quotaCredentialsStates.find(({ id }) => id === params.get("state"));
const states = selected ? [selected] : quotaCredentialsStates;

function tag(root: HTMLElement) {
  const set = (element: Element | undefined | null, id: string) => element?.setAttribute("data-testid", id);
  for (const { id, props: { providerId } } of states) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    if (!frame) continue;
    set(frame.querySelector("[data-settings-item]"), id);
    set(frame.querySelector("h3"), `${id}-title`);
    set(frame.querySelector("p"), `${id}-instructions`);
    set(frame.querySelector("code"), `${id}-command`);
    const fields = frame.querySelectorAll("input");
    if (providerId === "cursor") {
      set(fields[0], `${id}-accessToken`);
      set(fields[1], `${id}-refreshToken`);
      set(fields[0]?.closest("label"), `${id}-accessToken-label`);
      set(fields[1]?.closest("label"), `${id}-refreshToken-label`);
    } else {
      const field = `${id}-${providerId === "exe-dev" ? "usageToken" : "platformApiKey"}`;
      set(fields[0], field);
      set(fields[0]?.closest("label"), `${field}-label`);
    }
    const buttons = frame.querySelectorAll("button");
    const configured = buttons.length > (providerId === "cursor" ? 2 : 1);
    set(buttons[0], `${id}-save`);
    if (configured) {
      set(buttons[1], `${id}-validate`);
      set(buttons[buttons.length - 1], `${id}-delete`);
    }
    if (providerId === "cursor") set(buttons[configured ? 2 : 1], `${id}-import`);
  }
}

export function QuotaCredentialsFixture() {
  const active = useRef<QuotaCredentialsState | null>(null);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const original = window.fetch;
    const reads = [...states];
    window.fetch = async (input, init) => {
      const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
      if (!path.startsWith(quotaCredentialsReadPath)) return original(input, init);
      const method = init?.method ?? (input instanceof Request ? input.method : "GET");
      const provider = path.slice(quotaCredentialsReadPath.length).split("/")[0];
      const index = reads.findIndex(({ props }) => props.providerId === provider);
      const state = method === "GET" ? index < 0 ? undefined : reads.splice(index, 1)[0] : active.current;
      if (!state || state.props.providerId !== provider) return Response.json({}, { status: 404 });
      const { status, body } = await quotaCredentialsFixtureReply(state, method, path);
      return Response.json(body, { status });
    };
    let mounted = true;
    void useI18nStore.getState().setLocale(params.get("locale") === "en" ? "en" : "ar").then((loaded) => {
      if (mounted) setReady(loaded);
    });
    return () => {
      mounted = false;
      window.fetch = original;
    };
  }, []);
  return (
    <I18nProvider>
      {ready && (
        <>
          <Tagger apply={tag} />
          <div dir="ltr" style={{ width: selected ? selected.width + 32 : quotaCredentialsFixtureWidth, padding: 16 }}>
            <div data-testid="quota-credentials-ready" style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: 12 }}>
              {states.map((state) => (
                <div
                  key={state.id}
                  data-testid={`${state.id}-frame`}
                  dir={state.direction}
                  style={{ width: state.width, display: "flex", flexDirection: "column" }}
                  onClickCapture={() => { active.current = state; }}
                >
                  <QuotaCredentials {...state.props} />
                </div>
              ))}
            </div>
          </div>
          <Toaster />
        </>
      )}
    </I18nProvider>
  );
}
