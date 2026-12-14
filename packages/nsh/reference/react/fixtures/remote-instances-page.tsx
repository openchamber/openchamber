import { useLayoutEffect, useState } from "react";

import { RemoteInstancesPage } from "@/components/sections/remote-instances/RemoteInstancesPage";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";
import { useUIStore } from "@/stores/useUIStore";

import { createWebAPIs } from "../../../../web/src/api/index";
import { remoteInstancesStateOf, sshFixture } from "../../../src/ui/remote-instances-page.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const state = remoteInstancesStateOf(new URLSearchParams(window.location.search).get("state"));
const apis = { ...createWebAPIs(), clientAuth: undefined };

function Page() {
  const [ready, setReady] = useState(false);
  const { t } = useI18n();
  useLayoutEffect(() => {
    const responses = new Map<string, object>([
      ["desktop_hosts_get", { hosts: state.host ? [state.host] : [], defaultHostId: "local" }],
      ["desktop_host_probe", { status: state.directError ?? "ok", latencyMs: 2 }],
      ["desktop_ssh_instances_get", { instances: state.ssh ? [sshFixture] : [] }],
      ["desktop_ssh_status", state.ssh ? [{ id: sshFixture.id, phase: state.ssh, detail: state.ssh === "error" ? "Connection ended." : undefined, localUrl: state.ssh === "ready" ? "http://127.0.0.1:32101" : undefined, startedByUs: false, updatedAtMs: 1, retryAttempt: 0, requiresUserAction: false }] : []],
      ["desktop_ssh_import_hosts", []],
    ]);
    Object.assign(window, {
      __OPENCHAMBER_ELECTRON__: state.desktop ? { runtime: "electron" } : undefined,
      __OPENCHAMBER_LOCAL_ORIGIN__: window.location.origin,
      __OPENCHAMBER_DESKTOP__: state.desktop ? { invoke: async (command: string) => responses.get(command) ?? null } : undefined,
    });
    useEnterprisePolicyStore.setState({ status: "known", remoteMachines: state.allow, devicesBlocked: true });
    useUIStore.getState().setSettingsRemoteInstancesSelectedId(state.ssh ? sshFixture.id : null);
    if (state.locale) void useI18nStore.getState().setLocale(state.locale);
    setReady(true);
  }, []);
  const tag = (root: HTMLElement) => {
    const frame = root.querySelector("[data-remote-frame]");
    frame?.setAttribute("data-testid", state.id);
    const add = Array.from(frame?.querySelectorAll("button") ?? []).find((button) => button.textContent?.trim() === t("settings.machines.add.short"));
    add?.setAttribute("data-testid", `${state.id}-machines-add`);
    const dialog = document.querySelector('[role="dialog"]');
    if (dialog?.textContent?.includes(t("desktopHostSwitcher.actions.edit"))) {
      dialog.setAttribute("data-testid", `${state.id}-edit-dialog`);
      dialog.querySelector("input")?.setAttribute("data-testid", `${state.id}-edit-label`);
      const save = Array.from(dialog.querySelectorAll("button")).find((button) => button.textContent?.trim() === t("settings.common.actions.saveChanges"));
      save?.setAttribute("data-testid", `${state.id}-edit-save`);
    }
  };
  return <div data-remote-frame="" dir={state.direction} style={{ width: state.width, height: 650 }}><Tagger apply={tag} />{ready ? <RemoteInstancesPage /> : null}</div>;
}

export function RemoteInstancesPageFixture() {
  return <I18nProvider><RuntimeAPIContext.Provider value={apis}><TooltipProvider><PortalsInFixture /><Page /></TooltipProvider></RuntimeAPIContext.Provider></I18nProvider>;
}
