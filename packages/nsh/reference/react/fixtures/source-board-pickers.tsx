import { useLayoutEffect, useState } from "react";
import { SourceBoardProjectPicker, SourceBoardRepositoryPicker, SourceBoardContainerPicker } from "@/components/sourceBoard/SourceBoardPickers";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { Toaster } from "@/components/ui/sonner";
import { linearLikeTrackerDescriptor } from "@/lib/trackers/descriptor.fixture";
import { useTrackerRegistry } from "@/lib/trackers/registry";
import { useTrackerAuthStore } from "@/stores/useTrackerAuthStore";
import { createWebAPIs } from "../../../../web/src/api/index";

import { accounts, containers, projects, repositories, sourceBoardPickersStates, type SourceBoardPickerState } from "../../../src/ui/source-board-pickers.states";
import { LogoProviders } from "./openchamber-logo";
import { PortalsInFixture } from "./portals";

const mark = (element: Element | null | undefined, id: string) => element?.setAttribute("data-testid", id);

function installContainerState() {
  const states = sourceBoardPickersStates.flatMap((state) => state.kind === "container" ? [state] : []);
  const entries = Object.fromEntries(states.map((state) => [
    state.provider,
    {
      status: state.accountState === "unloaded" ? null : state.accountState === "disconnected" ? { connected: false as const }
        : { connected: true as const, accounts: state.accountState === "accounts" ? [...accounts] : [] },
      isLoading: false,
      hasChecked: state.accountState !== "unloaded",
    },
  ]));
  const ordered = states.map((state) => {
    const descriptor = linearLikeTrackerDescriptor({ id: state.provider });
    return { ...descriptor, capabilities: { ...descriptor.capabilities, projectMapping: state.mapping, multipleAccounts: state.accountState === "accounts" } };
  });
  useTrackerRegistry.setState({ ordered, byId: new Map(ordered.map((entry) => [entry.id, entry])), status: "ready", holdsList: true });
  useTrackerAuthStore.setState({ entries });
}

function ProjectCase({ state }: { state: Extract<SourceBoardPickerState, { kind: "project" }> }) {
  const [selected, setSelected] = useState(projects[state.selected]);
  return <SourceBoardProjectPicker
    projects={projects}
    selected={selected}
    ariaLabel={state.direction === "rtl" ? "المشروع" : "Project"}
    onSelect={(id) => {
      const project = projects.find((entry) => entry.id === id);
      if (project) setSelected(project);
    }}
    size={state.size}
    sheet={state.sheet}
  />;
}

function RepositoryCase({ state }: { state: Extract<SourceBoardPickerState, { kind: "repository" }> }) {
  const [selected, setSelected] = useState(state.selected);
  return <SourceBoardRepositoryPicker repositories={state.empty ? [] : repositories} selected={selected} onSelect={setSelected} root="/work" allAvailable={state.allAvailable} sheet={state.sheet} />;
}

function ContainerCase({ state }: { state: Extract<SourceBoardPickerState, { kind: "container" }> }) {
  const [selected, setSelected] = useState(state.selected);
  return <SourceBoardContainerPicker
    provider={state.provider}
    containers={state.selected === null && !state.result ? [] : containers}
    selectedContainerId={selected}
    onSelectContainer={setSelected}
    onAccountSwitched={() => {}}
  />;
}

function Picker({ state }: { state: SourceBoardPickerState }) {
  switch (state.kind) {
    case "project": return <ProjectCase state={state} />;
    case "repository": return <RepositoryCase state={state} />;
    case "container": return <ContainerCase state={state} />;
  }
}

function tagPopups(state: SourceBoardPickerState) {
  const popup = [...document.querySelectorAll('[role="dialog"], [role="menu"]')].find((element) => !element.hasAttribute("hidden"));
  if (!popup) return;
  mark(popup, `${state.id}-popup`);
  mark(popup.querySelector("input"), `${state.id}-root`);
  mark(popup.querySelector('[role="status"]'), `${state.id}-empty`);
  const commandRows = [...popup.querySelectorAll('[data-slot="command-item"], button')];
  if (state.kind === "project") {
    for (const project of projects) mark(commandRows.find((row) => row.textContent?.trim() === project.label), `${state.id}-${project.id}`);
  } else if (state.kind === "repository") {
    for (const repository of repositories) {
      mark(commandRows.find((row) => row.textContent?.trim() === repository.slice("/work/".length)), `${state.id}-repository:${repository}`);
    }
    mark(commandRows.find((row) => row.textContent?.trim() === "All repositories"), `${state.id}-all`);
  } else {
    const menuRows = [...popup.querySelectorAll('[role="menuitemradio"]')];
    mark(menuRows[0], `${state.id}-all`);
    for (const container of containers) mark(menuRows.find((row) => row.textContent?.trim() === container.name), `${state.id}-${container.id}`);
    for (const account of accounts) mark(menuRows.find((row) => row.textContent?.includes(account.name ?? account.id)), `${state.id}-account-${account.id}`);
  }
}

export function SourceBoardProjectPickerFixture() {
  const [ready, setReady] = useState(false);
  const [api] = useState(() => {
    const web = createWebAPIs();
    const trackers = web.trackers;
    if (!trackers) throw new Error("Tracker API unavailable");
    return {
      ...web,
      trackers: {
        ...trackers,
        authActivate: async (provider: string, id: string) => {
          const state = sourceBoardPickersStates.find((candidate) => candidate.kind === "container" && candidate.provider === provider);
          if (state?.kind === "container" && state.result === "pending") return new Promise<never>(() => {});
          if (state?.kind === "container" && state.result === "error") throw new Error("The tracker refused the account switch");
          return { connected: true as const, accounts: accounts.map((entry) => ({ ...entry, current: entry.id === id })) };
        },
      },
    };
  });
  useLayoutEffect(() => {
    installContainerState();
    setReady(true);
    let active: SourceBoardPickerState | undefined;
    const activate = (event: Event) => {
      if (!(event.target instanceof Element)) return;
      const frame = event.target.closest("[data-picker-frame]");
      const state = sourceBoardPickersStates.find((entry) => entry.id === frame?.getAttribute("data-picker-frame"));
      if (state) active = state;
    };
    const tag = () => {
      for (const state of sourceBoardPickersStates) {
        mark(document.querySelector(`[data-picker-frame="${state.id}"] > button`), state.id);
      }
      if (active) tagPopups(active);
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { subtree: true, childList: true });
    document.addEventListener("pointerdown", activate, true);
    document.addEventListener("focusin", activate, true);
    return () => {
      observer.disconnect();
      document.removeEventListener("pointerdown", activate, true);
      document.removeEventListener("focusin", activate, true);
    };
  }, []);
  return ready ? (
    <LogoProviders>
      <RuntimeAPIContext.Provider value={api}>
        <PortalsInFixture />
        <div className="flex flex-col items-start gap-3 bg-background p-4">
          {sourceBoardPickersStates.map((state) => (
            <div key={state.id} data-picker-frame={state.id} data-testid={`${state.id}-frame`} dir={state.direction} className="flex" style={{ width: state.width }}>
              <Picker state={state} />
            </div>
          ))}
        </div>
        <Toaster />
      </RuntimeAPIContext.Provider>
    </LogoProviders>
  ) : null;
}
