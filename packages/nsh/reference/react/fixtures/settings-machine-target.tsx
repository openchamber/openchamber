import { useContext, useEffect, useState } from "react";

import { SettingsMachineTarget } from "@/components/sections/shared/SettingsMachineTarget";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { MachineCredentialLock } from "@/hooks/useMachineSettingsSupport";
import { SettingsDirectoryContext } from "@/hooks/useSettingsDirectory";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { useNodesStore, type NodeMark } from "@/lib/locations/nodes-store";
import { selectSettingsTarget, SettingsTargetAreaContext, SettingsTargetSelection } from "@/lib/settings/machine-target";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { settingsMachineTargetStateOf, targetMachineName, type MachineTargetState } from "../../../src/ui/settings-machine-target.states";
import { Tagger } from "./tag";

const params = new URLSearchParams(location.search);
const state = settingsMachineTargetStateOf(params.get("state") ?? "");

function setup(state: MachineTargetState) {
  const { machine, reach, directory } = state;
  const oldNodes = useNodesStore.getState();
  const projects = useProjectsStore.getState().projects;
  const mark: NodeMark | null = machine && reach ? {
    id: machine, name: targetMachineName, reach, projects: [], projectsKnown: state.projectsKnown,
    serverId: null, state: "complete", conflicts: 0, route: null, slots: null,
  } : null;
  const nodes = new Map(mark ? [[mark.id, mark]] : []);
  useNodesStore.setState({
    nodes,
    loaded: !state.pending,
    reportedCheckouts: machine && directory && state.available ? new Map([[machine, [directory]]]) : new Map(),
  });
  useProjectsStore.setState({ projects: [] });
  selectSettingsTarget(state.area, machine, directory);
  const previous = window.fetch;
  window.fetch = async (request) => {
    const { pathname } = new URL(request instanceof Request ? request.url : String(request), location.origin);
    if (pathname === "/api/openchamber/settings/capability") {
      if (!state.support) return new Promise<Response>(() => undefined);
      const status = { supported: 200, failed: 500, forbidden: 403, unsupported: 404 }[state.support];
      return Response.json({ machineSettings: 1, enterpriseMode: state.enterpriseMode }, { status });
    }
    return Response.json({ data: [] });
  };
  return () => {
    window.fetch = previous;
    selectSettingsTarget(state.area, null, null);
    useNodesStore.setState(oldNodes);
    useProjectsStore.setState({ projects });
  };
}

function TargetContents() {
  const area = useContext(SettingsTargetAreaContext);
  const directory = useContext(SettingsDirectoryContext);
  const lock = useContext(MachineCredentialLock);
  return <div data-testid={`${state.id}-contents`} className="flex flex-col items-start p-2">
    <span>{area}</span>
    <span>{directory ?? "Global"}</span>
    {lock ? <span>{lock}</span> : null}
  </div>;
}

function Frame() {
  const { t } = useI18n();
  const tag = (root: HTMLElement) => {
    const frame = root.querySelector(`[data-testid="${state.id}"]`);
    const retry = [...(frame?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.trim() === t("settings.machineUnavailable.retry"));
    const local = [...(frame?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.trim() === t("settings.machineUnavailable.useThisComputer"));
    if (retry) frame?.firstElementChild?.setAttribute("data-testid", `${state.id}-unavailable`);
    retry?.setAttribute("data-testid", `${state.id}-unavailable-retry`);
    local?.setAttribute("data-testid", `${state.id}-unavailable-local`);
  };
  return (
    <div data-testid={state.id} dir={state.direction} style={{ width: state.width, height: 260 }}>
      <Tagger apply={tag} />
      <SettingsTargetSelection.Provider value={selectSettingsTarget}>
        <SettingsMachineTarget area={state.area} scope={state.scope}>
          <TargetContents />
        </SettingsMachineTarget>
      </SettingsTargetSelection.Provider>
    </div>
  );
}

export function SettingsMachineTargetFixture() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const teardown = setup(state);
    if (state.direction === "rtl") void useI18nStore.getState().setLocale("ar").then(() => setReady(true));
    else setReady(true);
    return teardown;
  }, []);
  return (
    <I18nProvider>
      <ThemeSystemProvider>
        <TooltipProvider>
          <div className="inline-flex flex-col items-start bg-background p-4 text-foreground">
            {ready ? <Frame /> : null}
          </div>
        </TooltipProvider>
      </ThemeSystemProvider>
    </I18nProvider>
  );
}
