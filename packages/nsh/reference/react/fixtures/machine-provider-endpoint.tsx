import { useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";

import { MachineProviderEndpoint } from "@/components/sections/providers/MachineProviderEndpoint";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as german } from "@/lib/i18n/messages/de";

import {
  fixtureLocale,
  machineProviderEndpointColumns,
  machineProviderEndpointStates,
  type MachineProviderEndpointState,
} from "../../../src/ui/machine-provider-endpoint.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of machineProviderEndpointStates) {
    const details = root.querySelector<HTMLDetailsElement>(`[data-testid="${id}-frame"] > details`);
    if (!details) continue;
    details.dataset.testid = id;
    details.querySelector("summary")?.setAttribute("data-testid", `${id}-summary`);
    const form = details.querySelector("form");
    if (!form) continue;
    const url = form.querySelector('input[type="url"]');
    const key = form.querySelector('input[type="password"]');
    const copyId = form.querySelector('input:not([type])');
    const parts = [
      [form, "form"],
      [form.firstElementChild, "warning"],
      [url, "url"],
      [url?.closest("form > div"), "url-field"],
      [key, "key"],
      [key?.closest("form > div"), "key-field"],
      [copyId, "copy-id"],
      [copyId?.closest("form > div"), "copy-id-field"],
      [form.querySelector("p:not(:first-child):not([role])"), "conflict"],
      [form.querySelector('[role="alert"]'), "alert"],
      [form.querySelector('button[type="submit"]'), "submit"],
    ] as const;
    for (const [element, part] of parts) {
      if (details.open) element?.setAttribute("data-testid", `${id}-${part}`);
      else element?.removeAttribute("data-testid");
    }
  }
}

function edit(input: HTMLInputElement | null, value: string | undefined) {
  if (!input || value === undefined) return;
  flushSync(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function MockRuntime() {
  useLayoutEffect(() => {
    const fetch = window.fetch;
    const outcomes = new Map(machineProviderEndpointStates.map(({ props, outcome }) => [props.providerId, outcome]));
    window.fetch = async (input, init) => {
      const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
      if (path !== "/api/provider/edit-connection/machine") return fetch(input, init);
      const body: { providerID: string; copyID?: string } = JSON.parse(String(init?.body));
      const outcome = outcomes.get(body.providerID);
      if (outcome === "saved" || (outcome === "conflict" && body.copyID)) return new Response(null, { status: 204 });
      if (outcome === "disconnected" && !body.copyID) return Response.json({ code: "conflict" }, { status: 409 });
      if (outcome === "busy") {
        return new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
        });
      }
      return Response.json({ code: outcome ?? "failed" }, { status: 409 });
    };
    return () => { window.fetch = fetch; };
  }, []);
  return null;
}

function EndpointFrame({ state }: { state: MachineProviderEndpointState }) {
  const { id, width, direction, props } = state;
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const details = frame.current?.querySelector("details");
    if (!details) return;
    const form = details.querySelector("form");
    if (!form) return;
    const refresh = () => {
      const root = document.getElementById("fixture");
      if (root) tag(root);
    };
    details.addEventListener("toggle", refresh);
    let active = true;
    const observer = new MutationObserver(() => {
      const copyInput = form.querySelector<HTMLInputElement>("input:not([type])");
      if (!copyInput) return;
      observer.disconnect();
      queueMicrotask(() => {
        if (!active) return;
        edit(copyInput, props.defaultDraft?.copyId ?? "");
        if (props.defaultDraft?.result !== "conflict") form.requestSubmit();
      });
    });
    queueMicrotask(() => {
      if (!active || !props.defaultOpen) return;
      details.open = true;
      refresh();
      edit(form.querySelector('input[type="url"]'), props.defaultDraft?.url);
      edit(form.querySelector('input[type="password"]'), props.defaultDraft?.key);
      if (props.defaultDraft?.result === "conflict" || props.defaultDraft?.copyId) {
        observer.observe(form, { childList: true, subtree: true });
      }
      if (props.saving || props.defaultDraft?.result) form.requestSubmit();
    });
    return () => {
      active = false;
      observer.disconnect();
      details.removeEventListener("toggle", refresh);
    };
  }, [props]);
  return (
    <div ref={frame} data-testid={`${id}-frame`} dir={direction} style={{ width }}>
      <MachineProviderEndpoint
        providerId={props.providerId}
        directory={props.directory}
        version={props.version}
        onSaved={() => undefined}
      />
    </div>
  );
}

export function MachineProviderEndpointFixture() {
  useLayoutEffect(() => {
    useI18nStore.setState({ locale: fixtureLocale, dictionary: german });
  }, []);
  return (
    <I18nProvider>
      <MockRuntime />
      <Tagger apply={tag} />
      <div dir="ltr" style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {machineProviderEndpointColumns.map((column) => (
          <div key={column[0].id} style={{ display: "flex", flexDirection: "column", gap: 12, width: 300 }}>
            {column.map((state) => <EndpointFrame key={state.id} state={state} />)}
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
