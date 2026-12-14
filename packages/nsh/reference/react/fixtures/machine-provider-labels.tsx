import { useLayoutEffect, useState } from "react";

import { MachineProviderLabels } from "@/components/sections/providers/MachineProviderLabels";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import {
  machineProviderLabelsButtonIds,
  machineProviderLabelsInputIds,
  machineProviderLabelsResponseFor,
  machineProviderLabelsStates,
} from "../../../src/ui/machine-provider-labels.states";

function installLabelsApi() {
  const original = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const request = new Request(input, init);
    const match = /\/api\/provider\/([^/]+)\/labels\/machine$/.exec(new URL(request.url).pathname);
    if (match) {
      const response = machineProviderLabelsResponseFor(decodeURIComponent(match[1] ?? ""));
      if (!response) return new Response("{}", { status: 500 });
      return new Response(JSON.stringify(response), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return original(input, init);
  };
  return true;
}

function tagParts() {
  for (const state of machineProviderLabelsStates) {
    const frame = document.querySelector(`[data-testid="${state.id}-frame"]`);
    const form = frame?.querySelector("form");
    if (!frame || !form) continue;
    frame.firstElementChild?.setAttribute("data-testid", state.id);
    const inputs = machineProviderLabelsInputIds(state);
    form.querySelectorAll("input").forEach((input, index) => {
      if (inputs[index]) input.setAttribute("data-testid", `${state.id}-${inputs[index]}`);
    });
    const buttons = machineProviderLabelsButtonIds(state);
    form.querySelectorAll("button").forEach((button, index) => {
      if (buttons[index]) button.setAttribute("data-testid", `${state.id}-${buttons[index]}`);
    });
    form.querySelector('[role="alert"]')?.setAttribute("data-testid", `${state.id}-failed`);
  }
}

function Tagging() {
  useLayoutEffect(() => {
    const observer = new MutationObserver(tagParts);
    tagParts();
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return null;
}

export function MachineProviderLabelsFixture() {
  useState(installLabelsApi);
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {machineProviderLabelsStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <MachineProviderLabels directory="/work/openchamber" providerId={state.providerId} onSaved={() => undefined} onCancel={() => undefined} />
            </div>
          ))}
          <Tagging />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
