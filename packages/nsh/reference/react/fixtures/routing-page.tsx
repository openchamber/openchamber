import * as React from "react";

import { RoutingPage } from "@/components/sections/routing/RoutingPage";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { reportSettingsSaveState } from "@/lib/persistence";
import { useConfigStore } from "@/stores/useConfigStore";
import { useRoutingStore } from "@/stores/useRoutingStore";

import {
  routingAgents, routingDefaultFallback, routingNoFallback, routingPageStates,
  routingProviders, routingScenarios, routingSeed,
} from "../../../src/ui/routing-page.states";
import { Tagger } from "./tag";

const defaultModel = `${routingDefaultFallback.model.providerID}/${routingDefaultFallback.model.modelID}`;
const load = async () => undefined;

function seed(scenario: string) {
  useConfigStore.setState({
    providers: routingProviders,
    agents: routingAgents,
    providersLoaded: true,
    agentsLoaded: true,
    settingsDefaultModel: scenario === "prefilled" ? defaultModel : undefined,
    settingsDefaultVariant: null,
  });
  useRoutingStore.setState({
    ...routingSeed(scenario),
    load,
    saveConfig: async () => {
      if (scenario === "save-error") throw new Error("Fixture rejected the save.");
      if (scenario === "saving") await new Promise<void>(() => undefined);
    },
  });
}

function tagPages(root: HTMLElement) {
  for (const { id } of routingPageStates) {
    const page = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    if (!page) continue;
    page.setAttribute("data-testid", id);
    const tag = (node: Element | null | undefined, part: string) => node?.setAttribute("data-testid", `${id}-${part}`);
    const heading = page.querySelector("[data-settings-page-heading]");
    const body = heading?.parentElement;
    const [auto, categories] = Array.from(page.querySelectorAll("section"));
    const descriptions = body?.querySelectorAll(":scope > p");
    const seedState = useRoutingStore.getState();
    if (seedState.loadError) tag(descriptions?.[0], "load-error");
    if (seedState.loaded && seedState.config && !seedState.available) {
      tag(descriptions?.[seedState.loadError ? 1 : 0], "unavailable");
    }
    const settings = (item: string) => page.querySelector(`[data-settings-item="${item}"]`);
    const fallback = settings("routing.fallback-model");
    tag(settings("routing.enabled"), "enabled");
    tag(settings("routing.preserve-cache"), "preserve-cache");
    tag(fallback?.querySelector("[data-slot=dropdown-menu-trigger]"), "fallback");
    tag(auto?.querySelector("p:last-of-type.typography-meta:not(:has(button))"), "readiness");
    tag(body?.querySelector("[aria-live=assertive], [aria-live=polite]"), "save-status");
    const add = settings("routing.add-category");
    tag(add?.querySelector("input"), "new-category");
    tag(add?.querySelector("button"), "add-category");
    const rows = categories?.querySelector(".divide-y");
    tag(rows, "categories");
    Array.from(rows?.children ?? []).forEach((row, index) => {
      const part = `category-${index}`;
      tag(row, part);
      const disclosure = row.querySelector(":scope > div:first-child > button[aria-expanded]");
      tag(disclosure, `${part}-toggle`);
      const [title, summary] = Array.from(disclosure?.querySelectorAll(":scope > span") ?? []);
      tag(title, `${part}-title`);
      tag(summary, `${part}-summary`);
      const toggle = row.querySelector("[role=switch]");
      tag(toggle, `${part}-enabled`);
      tag(toggle?.querySelector("span"), `${part}-enabled-thumb`);
      const details = row.children[1];
      if (!details) return;
      tag(details, `${part}-details`);
      tag(details.querySelector("input"), `${part}-name`);
      const [agent, model] = Array.from(details.querySelectorAll(".grid [data-slot=dropdown-menu-trigger]"));
      tag(agent, `${part}-agent`);
      tag(model, `${part}-model`);
      const field = details.querySelector("textarea");
      tag(field?.parentElement?.parentElement, `${part}-description`);
      tag(field, `${part}-description-field`);
      tag(details.querySelector("[role=separator]"), `${part}-description-resize`);
      const actions = details.lastElementChild;
      if (actions?.children.length === 2) tag(actions.firstElementChild, `${part}-reset`);
      tag(actions?.lastElementChild, `${part}-remove`);
    });
    const restore = rows?.nextElementSibling;
    if (restore && restore !== add) {
      Array.from(restore.children).forEach((button, index) => tag(button, `restore-${index}`));
    }
  }
}

export function RoutingPageFixture() {
  const [scenario, setScenario] = React.useState(() => {
    seed("ready");
    return "ready";
  });
  const choose = async (next: string) => {
    reportSettingsSaveState("saved");
    const language = next === "translated" ? "uk" : "en";
    if (useI18nStore.getState().locale !== language) await useI18nStore.getState().setLocale(language);
    seed(next);
    setScenario(next);
  };
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagPages} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          <div style={{ display: "flex", width: 720, flexWrap: "wrap", gap: 4 }}>
            {Object.keys(routingScenarios).map((id) => (
              <Button key={id} data-testid={`routing-case-${id}`} size="xs" onClick={() => void choose(id)}>{id}</Button>
            ))}
            <Button data-testid="routing-default-arrives" size="xs" onClick={() => useConfigStore.setState({ settingsDefaultModel: defaultModel })}>
              default arrives
            </Button>
            <Button data-testid="routing-server-clears-fallback" size="xs" onClick={() => useRoutingStore.setState({ config: routingNoFallback })}>
              server clears fallback
            </Button>
          </div>
          <div key={scenario} data-testid={`routing-state-${scenario}`} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
            {(scenario === "ready" ? routingPageStates : routingPageStates.slice(0, 1)).map((state) => (
              <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
                <RoutingPage />
              </div>
            ))}
          </div>
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
