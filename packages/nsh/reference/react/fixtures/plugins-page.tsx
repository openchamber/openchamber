import { useLayoutEffect, useState } from "react";

import { PluginsPage } from "@/components/sections/plugins/PluginsPage";
import { Button } from "@/components/ui/button";
import { I18nProvider } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { usePluginsStore } from "@/stores/usePluginsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { fixtureContent, fixturePluginDirectory, fixturePluginEntry, fixturePluginFile, fixtureProjectEntry, fixtureUserFile, pluginEntryState, pluginFileState, pluginPageStates } from "../../../src/ui/plugins-page.states";
import type { PluginPageState } from "../../../src/ui/plugins-page.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

export function PluginsPageFixture() {
  const [state, setState] = useState<PluginPageState>("entry");
  const [mounted, setMounted] = useState(false);
  const [pending] = useState<{ finish?: () => void }>({});
  const select = (next: PluginPageState) => {
    const file = next === "file" || next === "file-loading" || next === "file-error" || next === "rtl";
    usePluginsStore.setState({
      selectedId: next === "grid" ? null : file ? pluginFileState(next).id : pluginEntryState(next).id,
      loadedDirectory: next === "stale" ? "/fixture/other" : fixturePluginDirectory,
      entries: [{ ...fixturePluginEntry, policyResource: next === "blocked" ? "plugin:fixture-plugin" : undefined }, fixtureProjectEntry],
      readFile: async () => {
        if (next === "file-loading") return new Promise(() => {});
        if (next === "file-error") return null;
        const current = pluginFileState(next);
        return { content: fixtureContent, scope: current.scope, fileName: current.fileName };
      },
    });
    setState(next);
  };
  useLayoutEffect(() => {
    const projects = useProjectsStore.getState();
    const plugins = usePluginsStore.getState();
    const getPolicies = opencodeClient.getIntegrationPolicies;
    opencodeClient.getIntegrationPolicies = async () => [{ effect: "deny", resource: "plugin:fixture-plugin", path: "/fixture/opencode.json" }];
    useProjectsStore.setState({ projects: [{ id: "fixture", path: fixturePluginDirectory }], activeProjectId: "fixture" });
    const remove = async () => new Promise<{ ok: boolean }>((resolve) => {
      pending.finish = () => { usePluginsStore.getState().setSelected(null); resolve({ ok: true }); pending.finish = undefined; };
    });
    usePluginsStore.setState({
      loadedRuntimeKey: getRuntimeKey(), files: [fixturePluginFile, fixtureUserFile], draft: null,
      loadPlugins: async () => true, loadRegistryInfo: async () => true, checkUpdates: async () => true,
      updateEntry: async (id, change) => {
        usePluginsStore.setState((previous) => ({ entries: previous.entries.map((entry) => entry.id === id ? { ...entry, ...change } : entry) }));
        return { ok: true };
      },
      updateFile: async () => ({ ok: true }), deleteEntry: remove, deleteFile: remove,
    });
    select("entry");
    setMounted(true);
    return () => {
      opencodeClient.getIntegrationPolicies = getPolicies;
      useProjectsStore.setState(projects, true);
      usePluginsStore.setState(plugins, true);
    };
  }, [pending]);
  useLayoutEffect(() => {
    const tag = () => {
      const panel = document.querySelector('[data-slot="dialog-content"]');
      if (!panel) return;
      const buttons = panel.querySelector('[data-slot="dialog-footer"]')?.querySelectorAll("button");
      if (!buttons || buttons.length !== 2) return;
      panel.setAttribute("data-testid", "plugins-page-confirm");
      buttons[0]?.setAttribute("data-testid", "plugins-page-cancel");
      buttons[1]?.setAttribute("data-testid", "plugins-page-remove");
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { subtree: true, childList: true });
    tag();
    return () => observer.disconnect();
  }, []);
  return <I18nProvider>
    <div className="flex w-fit flex-col gap-2 bg-background p-4">
      <div className="flex flex-wrap gap-1">
        {pluginPageStates.map((item) => <Button key={item} data-testid={`plugins-state-${item}`} size="xs" variant="ghost" onClick={() => select(item)}>{item}</Button>)}
        <Button data-testid="plugins-finish-delete" variant="ghost" size="xs" onClick={() => pending.finish?.()}>Finish delete</Button>
      </div>
      <div data-testid="plugins-page-frame" dir={state === "rtl" ? "rtl" : "ltr"} style={{ width: state === "rtl" ? 300 : 600, height: 680 }}>
        {mounted ? <PluginsPage /> : null}
      </div>
      <Tagger apply={(root) => {
        const frame = root.querySelector('[data-testid="plugins-page-frame"]');
        frame?.querySelector('[settings-item="plugins.spec"] input, input:not([type="search"])')?.setAttribute("data-testid", "plugins-page-spec");
        const textarea = frame?.querySelector("textarea");
        textarea?.setAttribute("data-testid", state === "file" || state === "rtl" ? "plugins-page-content-field" : "plugins-page-options-field");
        frame?.querySelector('[role="alert"]')?.setAttribute("data-testid", "plugins-page-read-error");
        const buttons = frame?.querySelectorAll("header button");
        buttons?.[0]?.setAttribute("data-testid", "plugins-page-back");
        buttons?.[1]?.setAttribute("data-testid", "plugins-page-delete");
      }} />
      <PortalsInFixture />
    </div>
  </I18nProvider>;
}
