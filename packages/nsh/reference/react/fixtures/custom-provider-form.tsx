import { useLayoutEffect } from "react";

import { CustomProviderForm } from "@/components/sections/providers/CustomProviderForm";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { CUSTOM_PROVIDER_FORM_ID, customProviderDiscoveredModels, customProviderExistingIds, customProviderFormState } from "../../../src/ui/custom-provider-form.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const ID = CUSTOM_PROVIDER_FORM_ID;
const params = new URLSearchParams(location.search);
const state = customProviderFormState(params.get("state"));
const initialValues = state.initialValues?.();

const tag = (element: Element | null | undefined, testID: string) => {
  if (element && element.getAttribute("data-testid") !== testID) element.setAttribute("data-testid", testID);
};

const tagForm = (root: HTMLElement) => {
  const form = root.querySelector("form");
  if (!form) return;
  tag(form, ID);
  const inputs = [...form.querySelectorAll("input")];
  tag(inputs[0], `${ID}-provider-id`);
  tag(form.querySelector('input[aria-label="Base URL"]'), `${ID}-base-url`);
  tag(form.querySelector('input[aria-label="Certificate file"]'), `${ID}-tls-cert`);
  const labels = [...form.querySelectorAll("button")];
  tag(labels.find((button) => button.textContent === "Client certificate"), `${ID}-tls-trigger`);
  tag(labels.find((button) => button.textContent === "Find models"), `${ID}-discover`);
  tag(labels.find((button) => button.textContent?.startsWith("Add selected (")), `${ID}-discovery-import`);
  const modelToggles = form.querySelectorAll<HTMLButtonElement>('button[aria-expanded][aria-controls]');
  let modelIndex = 0;
  for (const toggle of modelToggles) {
    if (!toggle.textContent?.match(/^(?:New model|Acme Large|Acme Small|Vision Pro|Tiny)/)) continue;
    tag(toggle, `${ID}-model-${modelIndex++}-toggle`);
  }
  const buttons = [...form.querySelectorAll(":scope > div:last-child button")];
  const [first, second, third] = buttons;
  if (state.withCancel && state.withDisconnect) {
    tag(first, `${ID}-back`);
    tag(second, `${ID}-disconnect`);
    tag(third, `${ID}-submit`);
  } else if (state.withCancel) {
    tag(first, `${ID}-back`);
    tag(second, `${ID}-submit`);
  } else tag(first, `${ID}-submit`);
  tag(form.querySelector('[role="group"]'), `${ID}-icons`);
  form.querySelectorAll(`[data-testid="${ID}-icons"] button`).forEach((button, index) => {
    tag(button, `${ID}-icon-${["default", "server", "cloud", "database", "terminal", "code", "ai"][index]}`);
  });
  const choices = { mode: ["automatic", "manual"], format: ["openai", "openrouter", "litellm"] };
  const groups = [...form.querySelectorAll('[role="group"]')].slice(1);
  Object.entries(choices).forEach(([name, values], at) => {
    tag(groups[at], `${ID}-list-${name}`);
    groups[at]?.querySelectorAll("button").forEach((button, index) => tag(button, `${ID}-list-${name}-chip-${values[index]}`));
  });
};

export function CustomProviderFormFixture() {
  const container = document.getElementById("fixture");
  useLayoutEffect(() => {
    if (container) container.dir = state.direction;
    const fetch = window.fetch;
    window.fetch = (request, init) => {
      const url = new URL(request instanceof Request ? request.url : request, location.href);
      if (state.openCodeVersion && url.pathname === "/api/info") return Promise.resolve(Response.json({ version: state.openCodeVersion }));
      if (url.pathname === "/api/provider/discover-models" || url.pathname === "/api/provider/discover-models/machine") {
        if ((params.get("discovery") ?? state.discovery) === "ok") {
          return Promise.resolve(Response.json({ models: customProviderDiscoveredModels }));
        }
        return Promise.resolve(Response.json({}, { status: 503 }));
      }
      return fetch(request, init);
    };
    return () => { window.fetch = fetch; };
  }, [container]);
  return (
    <I18nProvider>
      <TooltipProvider>
        <OverlayContainerContext.Provider value={container}>
          <div style={{ padding: 16, width: 640 }}>
            <CustomProviderForm
              existingProviderIDs={new Set(customProviderExistingIds)}
              catalogProviders={state.catalog}
              mode={state.mode}
              initialValues={initialValues}
              allowExistingAuth={state.allowExistingAuth}
              authFailureHint={state.authFailureHint}
              directory={state.directory}
              busy={state.busy || params.get("busy") === "1"}
              onSubmit={() => undefined}
              onCancel={state.withCancel ? () => undefined : undefined}
              onDisconnect={state.withDisconnect ? () => undefined : undefined}
            />
          </div>
          <Tagger apply={tagForm} />
          <PortalsInFixture />
        </OverlayContainerContext.Provider>
      </TooltipProvider>
    </I18nProvider>
  );
}
