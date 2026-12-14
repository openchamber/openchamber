import * as React from "react";

import { ProviderApiKeyForm } from "@/components/sections/providers/ProviderApiKeyForm";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { providerApiKeyFormStates } from "../../../src/ui/provider-api-key-form.states";

const connectKey = () => Promise.resolve();
const noop = () => undefined;

function tag(root: HTMLElement) {
  for (const state of providerApiKeyFormStates) {
    const form = root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    if (!form) continue;
    form.setAttribute("data-testid", state.id);
    form.firstElementChild?.setAttribute("data-testid", `${state.id}-row`);
    form.querySelector('input[type="password"]')?.setAttribute("data-testid", `${state.id}-key`);
    form.querySelector("button")?.setAttribute("data-testid", `${state.id}-save`);
    const error = form.querySelector(":scope > p");
    error?.setAttribute("data-testid", `${state.id}-error`);
  }
}

function Tagger() {
  React.useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const run = () => {
      observer.disconnect();
      tag(root);
      observer.observe(root, { childList: true, subtree: true });
    };
    const observer = new MutationObserver(run);
    run();
    return () => observer.disconnect();
  }, []);
  return null;
}

export function ProviderApiKeyFormFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 24, padding: 16 }}>
          {providerApiKeyFormStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} className="@container" style={{ width: state.width }}>
              <ProviderApiKeyForm integrationId="cloudflare-ai-gateway" keyMethod={state.keyMethod} connectKey={connectKey} onSaved={noop} />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
