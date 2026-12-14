import { useLayoutEffect, useRef, useState } from "react";
import { z } from "zod";

import { MachineProviderDiscovery } from "@/components/sections/providers/MachineProviderDiscovery";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";

import {
  discoveryDirectory, discoveryFixtureOutcome, discoveryLocale, machineProviderDiscoveryRows, machineProviderDiscoveryStates,
} from "../../../src/ui/machine-provider-discovery.states";
import { Tagger } from "./tag";

type Frame = (typeof machineProviderDiscoveryStates)[number];
const discoveryRoute = "/api/provider/discover-models/machine";
const discoveryBody = z.object({ providerID: z.string(), baseURL: z.string(), apiKey: z.string() });

function installDiscoveryEndpoint() {
  const fetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (url.pathname !== discoveryRoute) return fetch(input, init);

    const body = discoveryBody.safeParse(JSON.parse(String(init?.body)));
    if (!body.success) return Response.json({}, { status: 400 });
    const result = discoveryFixtureOutcome(body.data.providerID, body.data.baseURL, body.data.apiKey.length > 0);
    switch (result.status) {
      case "loading":
        return new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
        });
      case "error":
        return Response.json({ error: result.error }, { status: 422 });
      case "success":
        return Response.json({ models: result.models.map(({ id }) => ({ id, name: id })) });
    }
  };
  return () => { globalThis.fetch = fetch; };
}

function tag(root: HTMLElement) {
  for (const { id } of machineProviderDiscoveryStates) {
    const section = root.querySelector(`[data-testid="${id}-frame"] section`);
    const form = section?.querySelector("form");
    section?.setAttribute("data-testid", id);
    form?.setAttribute("data-testid", `${id}-form`);
    for (const [part, selector] of [["url", "input[type=url]"], ["key", "input[type=password]"]]) {
      const input = form?.querySelector(selector);
      input?.setAttribute("data-testid", `${id}-${part}`);
      input?.closest("label")?.setAttribute("data-testid", `${id}-${part}-label`);
    }
    form?.querySelector("button")?.setAttribute("data-testid", `${id}-submit`);
    const alert = section?.querySelector('[role="alert"]');
    alert?.setAttribute("data-testid", `${id}-error`);
    section?.querySelector("p:not([role])")?.setAttribute("data-testid", `${id}-empty`);
    const list = section?.querySelector("ul");
    list?.setAttribute("data-testid", `${id}-models`);
    list?.querySelectorAll("li").forEach((item, index) => item.setAttribute("data-testid", `${id}-model-${index}`));
  }
}

function DiscoveryFrame({ state }: { state: Frame }) {
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (state.baseURL === undefined) return;
    const input = frame.current?.querySelector<HTMLInputElement>("input[type=url]");
    if (!input) return;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, state.baseURL);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    if (state.discovery) {
      const pending = setTimeout(() => input.form?.requestSubmit(), 0);
      return () => clearTimeout(pending);
    }
  }, [state]);

  return (
    <div ref={frame} data-testid={`${state.id}-frame`} dir={state.direction ?? "ltr"} style={{ width: state.width }}>
      <MachineProviderDiscovery providerId={state.id} directory={discoveryDirectory} />
    </div>
  );
}

export function MachineProviderDiscoveryFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const restoreFetch = installDiscoveryEndpoint();
    const { locale, dictionary } = useI18nStore.getState();
    useI18nStore.setState({ locale: discoveryLocale, dictionary: french });
    setReady(true);
    return () => {
      restoreFetch();
      useI18nStore.setState({ locale, dictionary });
    };
  }, []);

  return ready && (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        <Tagger apply={tag} />
        {machineProviderDiscoveryRows.map((row) => (
          <div key={row[0].id} style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
            {row.map((state) => <DiscoveryFrame key={state.id} state={state} />)}
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
