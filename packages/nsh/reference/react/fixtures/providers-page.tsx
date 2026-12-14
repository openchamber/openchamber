import { useEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { ProvidersPage } from "@/components/sections/providers/ProvidersPage";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SettingsDirectoryContext } from "@/hooks/useSettingsDirectory";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { useConfigStore } from "@/stores/useConfigStore";
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";
import { useUIStore } from "@/stores/useUIStore";

import { providerPageCatalog, providerPageCandidate, providerPageConnected, providerPageDirectory, providerPageModels, providerPageProvider, providersPageStateOf, type ProvidersPageState } from "../../../src/ui/providers-page.states";
import { Tagger } from "./tag";

const parameters = new URLSearchParams(location.search);
const state = providersPageStateOf(parameters.get("state") ?? "");
const directory = providerPageDirectory;
const models = state.branch === "empty-models" ? [] : providerPageModels;
const provider = { ...providerPageProvider, models };

function installRuntime(branch: ProvidersPageState["branch"]) {
  const oldScoped = opencodeClient.getScopedSdkClient;
  const oldFetch = window.fetch;
  const oldConfig = useConfigStore.getState();
  const oldUI = useUIStore.getState();
  const oldPolicy = useEnterprisePolicyStore.getState();
  const sdk = OpenCode.make({
    baseUrl: "https://providers.test",
    fetch: async (request) => {
      const path = new URL(request instanceof Request ? request.url : request.toString()).pathname;
      if (path.endsWith("/plugin")) return Response.json({ data: [{ id: "fixture", source: { type: "builtin" }, features: {}, state: { status: "active" } }] });
      if (path.endsWith("/integration")) {
        if (branch === "loading-auth" || branch === "picker-loading") return new Promise<Response>(() => undefined);
        if (branch === "picker-failed") return Response.json({ message: "Fixture integration read failed" }, { status: 503 });
        const integrations = branch === "missing-auth"
          ? providerPageCatalog.integrations.map((integration) => ({ ...integration, connections: [] }))
          : providerPageCatalog.integrations;
        return Response.json({ data: integrations });
      }
      return Response.json({ data: [] });
    },
  });
  opencodeClient.getScopedSdkClient = () => sdk;
  window.fetch = async (request) => {
    const path = new URL(request instanceof Request ? request.url : String(request), location.origin).pathname;
    if (path === "/api/provider/disabled") return Response.json({ providers: [], enterpriseMode: branch === "locked" });
    if (path.endsWith("/source")) return Response.json({ sources: { user: { exists: false }, project: { exists: false } } });
    return Response.json({ data: [] });
  };
  useConfigStore.setState({
    activeDirectoryKey: directory,
    providers: branch === "empty-grid" || branch === "empty-models" ? [] : [provider],
    settingsOnlyProviders: branch === "empty-models" ? { [directory]: [provider] } : {},
    loadProviders: async () => undefined,
  });
  useUIStore.setState({
    settingsProvidersConnectRequested: branch.startsWith("picker") || branch === "candidate" || branch === "custom",
    settingsProvidersClassificationRequested: branch === "classification",
    settingsProvidersOpenRequested: ["detail", "empty-models", "missing-auth", "loading-auth"].includes(branch) ? providerPageConnected : null,
    hiddenModels: [],
  });
  useEnterprisePolicyStore.setState({ status: "known", enterpriseMode: branch === "locked" });
  return () => {
    opencodeClient.getScopedSdkClient = oldScoped;
    window.fetch = oldFetch;
    useConfigStore.setState(oldConfig);
    useUIStore.setState(oldUI);
    useEnterprisePolicyStore.setState(oldPolicy);
  };
}

function Page() {
  const { t } = useI18n();
  const pick = state.branch === "candidate" ? "OpenAI" : state.branch === "custom" ? t("settings.providers.page.custom.title") : "";
  const [selected, setSelected] = useState(false);
  const tag = (root: HTMLElement) => {
    const frame = root.querySelector(`[data-testid="${state.id}"]`);
    if (!frame) return;
    const name = (button: Element) => button.getAttribute("aria-label") ?? button.textContent?.trim() ?? "";
    const buttons = [...frame.querySelectorAll("button")];
    const connect = buttons.find((button) => name(button).startsWith(t("settings.providers.grid.connect")));
    connect?.setAttribute("data-testid", `${state.id}-grid-connect`);
    buttons.find((button) => name(button).startsWith("Anthropic"))?.setAttribute("data-testid", `${state.id}-grid-provider-anthropic`);
    const back = buttons.find((button) => name(button) === t("settings.providers.page.back"));
    back?.setAttribute("data-testid", `${state.id}-back`);
    const query = frame.querySelector(`input[placeholder="${CSS.escape(t("settings.providers.page.models.filterPlaceholder"))}"]`);
    query?.setAttribute("data-testid", `${state.id}-model-filter`);
    for (const [suffix, key] of [["hide-all", "settings.providers.page.actions.hideAll"], ["show-all", "settings.providers.page.actions.showAll"]] as const) {
      buttons.find((button) => name(button) === t(key))?.setAttribute("data-testid", `${state.id}-${suffix}`);
    }
    for (const model of models) {
      const text = [...frame.querySelectorAll("span")].find((entry) => entry.textContent === model.name && entry.classList.contains("truncate"));
      text?.parentElement?.parentElement?.setAttribute("data-testid", `${state.id}-model-${model.id}`);
    }
    if (back) frame.firstElementChild?.setAttribute("data-testid", `${state.id}-${query ? "detail" : "picker"}`);
    if (pick && !selected) {
      const button = buttons.find((button) => name(button).startsWith(pick));
      if (button) {
        setSelected(true);
        button.click();
      }
    }
  };
  return <div data-testid={state.id} dir={state.direction} style={{ width: state.width, height: state.height }}>
    <Tagger apply={tag} />
    <ProvidersPage />
  </div>;
}

export function ProvidersPageFixture() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const restore = installRuntime(state.branch);
    if (state.direction === "rtl") void useI18nStore.getState().setLocale("ar").then(() => setReady(true));
    else setReady(true);
    return restore;
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider>
        <SettingsDirectoryContext.Provider value={directory}>
          <div className="inline-flex flex-col items-start bg-background p-4 text-foreground">
            {ready ? <Page /> : null}
          </div>
        </SettingsDirectoryContext.Provider>
      </TooltipProvider>
    </I18nProvider>
  );
}
