import { useLayoutEffect, useState } from "react";

import { SettingsMachineUnavailable } from "@/components/sections/shared/SettingsMachineUnavailable";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n";
import { parseNodeMarks, useNodesStore } from "@/lib/locations/nodes-store";
import { selectSettingsTarget, SettingsTargetAreaContext, SettingsTargetSelection } from "@/lib/settings/machine-target";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";

import { availableCheckout, checkoutDirectory, settingsMachineUnavailableState } from "../../../src/ui/settings-machine-unavailable.states";
import { LogoProviders } from "./openchamber-logo";
import { PortalsInFixture } from "./portals";
import { Tag, Tagger } from "./tag";

const state = settingsMachineUnavailableState(new URLSearchParams(window.location.search).get("state"));
const directory = checkoutDirectory(state.props.machine);

function Fixture() {
  const { t, setLocale } = useI18n();
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const projects = useProjectsStore.getState();
    const nodes = useNodesStore.getState();
    const ui = useUIStore.getState();
    const fetch = window.fetch;
    window.fetch = (input, options) => {
      const url = new URL(input instanceof Request ? input.url : input, window.location.href);
      if (url.pathname === "/api/openchamber/nodes") return Promise.resolve(Response.json({ nodes: [] }));
      return fetch(input, options);
    };
    if (state.props.machine) {
      const marks = parseNodeMarks([{
        id: state.props.machine, state: "complete", conflicts: 0, reach: "online",
        projects: state.checkout ? [{ directory, path: availableCheckout.path, name: availableCheckout.label, worktrees: [] }] : [],
      }]);
      if (marks) useNodesStore.getState().applyMarks(marks);
    }
    useUIStore.setState({ isMobile: false, settingsProjectPath: null });
    useProjectsStore.setState({ projects: state.checkout && !state.props.machine ? [availableCheckout] : [], activeProjectId: null });
    selectSettingsTarget(state.props.area, state.props.machine, null);
    if (state.locale) void setLocale(state.locale);
    setReady(true);
    return () => {
      selectSettingsTarget(state.props.area, null, null);
      useProjectsStore.setState(projects);
      useNodesStore.setState(nodes);
      useUIStore.setState(ui);
      window.fetch = fetch;
    };
  }, [setLocale]);
  return (
    <div dir={state.direction} style={{ display: "flex", width: state.width, height: state.height }}>
      <Tagger apply={(root) => {
        const wrapper = root.querySelector(`[data-testid="${state.id}"]`);
        const headline = wrapper?.querySelector('[role="status"]');
        const copy = headline?.parentElement?.parentElement;
        headline?.setAttribute("data-testid", `${state.id}-content-title`);
        copy?.children[1]?.setAttribute("data-testid", `${state.id}-content-description`);
        copy?.parentElement?.setAttribute("data-testid", `${state.id}-content`);
        copy?.parentElement?.firstElementChild?.setAttribute("data-testid", `${state.id}-icon`);
        const buttons = Array.from(wrapper?.querySelectorAll("button") ?? []);
        buttons.find((button) => button.textContent?.trim() === t("settings.machineUnavailable.retry"))?.setAttribute("data-testid", `${state.id}-retry`);
        buttons.find((button) => button.textContent?.trim() === t("settings.machineUnavailable.useThisComputer"))?.setAttribute("data-testid", `${state.id}-local`);
        buttons.find((button) => button.getAttribute("aria-label") === t("settings.shared.projectSelector.switchProjectAria"))?.setAttribute("data-testid", `${state.id}-project`);
      }} />
      {ready ? (
        <SettingsTargetAreaContext.Provider value={state.props.area}>
          <SettingsTargetSelection.Provider value={selectSettingsTarget}>
            <Tag id={state.id}><SettingsMachineUnavailable {...state.props} onRetry={() => undefined} /></Tag>
          </SettingsTargetSelection.Provider>
        </SettingsTargetAreaContext.Provider>
      ) : null}
    </div>
  );
}

export function SettingsMachineUnavailableFixture() {
  return <LogoProviders><TooltipProvider><PortalsInFixture /><Fixture /></TooltipProvider></LogoProviders>;
}
