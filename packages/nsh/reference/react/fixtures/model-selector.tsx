import * as React from "react";

import { ModelSelector } from "@/components/sections/agents/ModelSelector";
import { I18nProvider } from "@/lib/i18n";
import { createEmptyDirectoryScopedConfig } from "@/stores/config/directorySnapshots";
import type { ProviderWithModelList } from "@/stores/config/types";
import { useConfigStore } from "@/stores/useConfigStore";
import { useRoutingStore } from "@/stores/useRoutingStore";
import { useUIStore } from "@/stores/useUIStore";

import { modelSelectorProviders, modelSelectorStatesOf } from "../../../src/ui/model-selector.states";
import type { ModelSelectorFixtureKind, ModelSelectorState } from "../../../src/ui/model-selector.states";
import { PortalsInFixture } from "./portals";

function seedStores(kind: ModelSelectorFixtureKind) {
  const loaded = kind === "ready" || kind === "mobile";
  const catalog: ProviderWithModelList[] = JSON.parse(JSON.stringify(modelSelectorProviders.map((provider) => ({ ...provider, env: [], options: {}, source: "config" }))));
  const providers: ProviderWithModelList[] = loaded ? catalog : [];
  useConfigStore.setState({ providers, providersLoaded: loaded, lastDisconnectReason: kind === "unavailable" ? "init_error" : null });
  const { activeDirectoryKey, agents, directoryScoped } = useConfigStore.getState();
  const scoped = { ...createEmptyDirectoryScopedConfig(providers, agents), providersLoaded: loaded };
  useConfigStore.setState({ directoryScoped: { ...directoryScoped, [activeDirectoryKey]: scoped, "/": scoped } });
  useUIStore.setState({ isMobile: kind === "mobile" });
  useRoutingStore.setState({ available: true, autoReady: true });
}

function StateFrame({ state }: { state: ModelSelectorState }) {
  const [selection, setSelection] = React.useState({ providerId: state.props.providerId, modelId: state.props.modelId });
  const [variant, setVariant] = React.useState<string | null | undefined>(state.props.variant);
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, display: "flex" }}>
      <ModelSelector
        {...state.props}
        providerId={selection.providerId}
        modelId={selection.modelId}
        variant={variant}
        onChange={(providerId, modelId) => setSelection({ providerId, modelId })}
        onVariantChange={state.withVariantChange ? setVariant : undefined}
      />
    </div>
  );
}

let lastOpened: string | null = null;

function tag(states: readonly ModelSelectorState[], kind: ModelSelectorFixtureKind) {
  for (const state of states) {
    const frame = document.querySelector(`[data-testid="${state.id}-frame"]`);
    if (!frame) continue;
    const [trigger, variant] = [...frame.querySelectorAll("button")];
    trigger?.setAttribute("data-testid", `${state.id}-trigger`);
    trigger?.querySelector("span.typography-meta")?.setAttribute("data-testid", `${state.id}-label`);
    const pending = (kind === "loading" || kind === "unavailable") && state.props.providerId === "";
    const marks = trigger ? [...trigger.querySelectorAll("svg, img")] : [];
    marks[0]?.setAttribute("data-testid", `${state.id}-${pending ? "status-icon" : "mark"}`);
    if (marks.length > 1) marks[marks.length - 1]?.setAttribute("data-testid", `${state.id}-chevron`);
    if (variant) {
      variant.setAttribute("data-testid", `${state.id}-variant`);
      variant.querySelectorAll("span")[1]?.setAttribute("data-testid", `${state.id}-variant-label`);
      variant.querySelector("svg")?.setAttribute("data-testid", `${state.id}-variant-chevron`);
      trigger?.parentElement?.setAttribute("data-testid", `${state.id}-group`);
    }
    if (trigger?.getAttribute("aria-expanded") === "true") {
      document.querySelector('[data-slot="dropdown-menu-content"]')?.setAttribute("data-testid", `${state.id}-picker`);
    }
  }
  const dialog = document.querySelector('[role="dialog"]');
  if (dialog && lastOpened) dialog.setAttribute("data-testid", `${lastOpened}-panel`);
}

function Tagger({ states, kind }: { states: readonly ModelSelectorState[]; kind: ModelSelectorFixtureKind }) {
  React.useLayoutEffect(() => {
    const remember = (event: Event) => {
      const frame = event.target instanceof Element ? event.target.closest("[data-testid$='-frame']") : null;
      const id = frame?.getAttribute("data-testid")?.replace(/-frame$/, "");
      if (id) lastOpened = id;
    };
    document.addEventListener("pointerdown", remember, true);
    document.addEventListener("click", remember, true);
    const observer = new MutationObserver(() => {
      observer.disconnect();
      tag(states, kind);
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded"] });
    });
    tag(states, kind);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded"] });
    return () => {
      observer.disconnect();
      document.removeEventListener("pointerdown", remember, true);
      document.removeEventListener("click", remember, true);
    };
  }, [kind, states]);
  return null;
}

function Fixture({ kind }: { kind: ModelSelectorFixtureKind }) {
  React.useState(() => seedStores(kind));
  const states = modelSelectorStatesOf[kind];
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {states.map((state) => (
          <StateFrame key={state.id} state={state} />
        ))}
      </div>
      <Tagger states={states} kind={kind} />
      <PortalsInFixture />
    </I18nProvider>
  );
}

export const ModelSelectorFixture = () => <Fixture kind="ready" />;
export const ModelSelectorLoadingFixture = () => <Fixture kind="loading" />;
export const ModelSelectorUnavailableFixture = () => <Fixture kind="unavailable" />;
export const ModelSelectorMobileFixture = () => <Fixture kind="mobile" />;
