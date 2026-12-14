import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SettingsView } from "@/components/views/SettingsView";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useI18n } from "@/lib/i18n";
import { settingsPageTitleKey } from "@/lib/settings/pageTitle";
import { useConfigStore } from "@/stores/useConfigStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import { settingsFrameHeight, settingsViewStates, voiceCases } from "../../../src/ui/settings-view.states";
import type { SettingsViewState } from "../../../src/ui/settings-view.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://settings.test", fetch: () => new Promise<Response>(() => {}) });
const runtime = createWebAPIs();
const directory = "/fixture";

function configureVoice(item: typeof voiceCases[number]) {
  useConfigStore.setState({
    showMessageTTSButtons: item.showMessageTTSButtons,
    autoReadAloudEnabled: item.autoReadAloudEnabled,
    voiceProvider: item.voiceProvider,
    dictationEnabled: item.dictationEnabled,
    sttProvider: "openai-compatible",
  });
}

function SettingsFixture() {
  const { t } = useI18n();
  const [state, setState] = useState<SettingsViewState>(settingsViewStates[0]);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const config = useConfigStore.getState();
    const ui = useUIStore.getState();
    const projects = useProjectsStore.getState();
    const originalShell = window.__OPENCHAMBER_ELECTRON__;
    configureVoice(voiceCases[0]);
    useProjectsStore.setState({ projects: [], activeProjectId: null });
    useUIStore.setState({ settingsPage: settingsViewStates[0].slug });
    setReady(true);
    return () => {
      window.__OPENCHAMBER_ELECTRON__ = originalShell;
      useConfigStore.setState(config);
      useUIStore.setState(ui);
      useProjectsStore.setState(projects);
    };
  }, []);
  const tag = (root: HTMLElement) => {
    const frame = root.querySelector('[data-testid="settings-view-frame"]');
    const view = frame?.querySelector("[data-settings-view]");
    view?.setAttribute("data-testid", "settings-view");
    const search = view?.querySelector<HTMLInputElement>("input[data-settings-search]");
    search?.setAttribute("data-testid", "settings-view-search");
    const titles = new Map(state.props.visiblePageSlugs.map((slug) => [t(settingsPageTitleKey(slug)), slug]));
    const config = useConfigStore.getState();
    const endpointIds = [
      ...((config.showMessageTTSButtons || config.autoReadAloudEnabled) && config.voiceProvider === "openai-compatible" ? ["voice.tts-endpoint-path"] : []),
      ...(config.dictationEnabled && config.sttProvider === "openai-compatible" ? ["voice.stt-endpoint-path"] : []),
    ];
    let endpoints = 0;
    for (const button of view?.querySelectorAll("button") ?? []) {
      const label = button.getAttribute("aria-label");
      const title = button.querySelector("span")?.textContent?.trim() ?? button.textContent?.trim() ?? "";
      const slug = titles.get(title);
      if (label === t("settings.view.actions.closeSettings")) button.setAttribute("data-testid", "settings-view-close");
      else if (label === t("settings.view.actions.backToSettings") || label === t("settings.view.actions.back")) button.setAttribute("data-testid", "settings-view-back");
      else if (label === t("settings.view.search.clear")) button.setAttribute("data-testid", "settings-view-clear");
      else if (slug && !search?.value.trim()) button.setAttribute("data-testid", `settings-view-nav-${slug}`);
      else if (search?.value === "add server" && title.includes(t("settings.mcp.sidebar.actions.addServerTitle"))) button.setAttribute("data-testid", "settings-view-result-mcp.create");
      else if (search?.value === "endpoint path" && title.includes(t("settings.voice.page.field.endpointPath"))) {
        const id = endpointIds[endpoints++];
        if (id) button.setAttribute("data-testid", `settings-view-result-${id}`);
      }
    }
  };
  return (
    <>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        <div style={{ maxWidth: 820, display: "flex", flexWrap: "wrap", gap: 4 }}>
          {settingsViewStates.map((item) => <Button key={item.id} variant="outline" size="sm" data-testid={`settings-case-${item.id}`} onClick={() => {
            window.__OPENCHAMBER_ELECTRON__ = item.id === "voice-desktop" ? { runtime: "electron" } : undefined;
            configureVoice(voiceCases[0]);
            useUIStore.setState({ settingsPage: item.slug });
            setState(item);
          }}>{item.id}</Button>)}
        </div>
        {state.id.startsWith("voice") ? (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
            {voiceCases.map((item) => <Button key={item.id} data-testid={`settings-voice-${item.id}`} variant="outline" size="sm" onClick={() => configureVoice(item)}>{item.id}</Button>)}
          </div>
        ) : null}
        <div data-testid="settings-view-frame" dir={state.direction} style={{ width: state.width, height: settingsFrameHeight }}>
          {ready ? <SettingsView key={state.id} {...state.props} onClose={() => undefined} /> : null}
        </div>
      </div>
    </>
  );
}

export function SettingsViewFixture() {
  return (
    <LogoProviders><TooltipProvider><RuntimeAPIContext.Provider value={runtime}>
      <SyncProvider sdk={sdk} directory={directory}><SettingsFixture /></SyncProvider>
    </RuntimeAPIContext.Provider></TooltipProvider></LogoProviders>
  );
}
