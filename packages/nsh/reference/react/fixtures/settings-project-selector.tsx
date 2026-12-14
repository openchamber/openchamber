import { useLayoutEffect, useRef, useState } from "react";

import { SettingsProjectSelector } from "@/components/sections/shared/SettingsProjectSelector";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n";
import { parseNodeMarks, useNodesStore } from "@/lib/locations/nodes-store";
import { selectSettingsTarget, SettingsTargetAreaContext, SettingsTargetSelection } from "@/lib/settings/machine-target";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { PROJECT_MACHINE, PROJECT_MACHINE_DIRECTORY, PROJECT_MACHINE_WORKTREE, PROJECT_SELECTOR, projectSelectorStates } from "../../../src/ui/settings-project-selector.states";
import type { ProjectSelectorState } from "../../../src/ui/settings-project-selector.states";
import { LogoProviders } from "./openchamber-logo";

function configure(state: ProjectSelectorState) {
  Object.defineProperty(window, "__VSCODE_CONFIG__", {
    value: state.vscode ? { panelType: "settings" } : undefined,
    configurable: true,
  });
  const area = state.area ?? "opencode";
  if (state.machine) {
    const marks = parseNodeMarks([{
      id: PROJECT_MACHINE,
      state: "complete",
      conflicts: 0,
      reach: "online",
      projects: state.projects.map((project) => ({
        directory: project.path,
        path: project.path === PROJECT_MACHINE_DIRECTORY ? "/repo" : "/other",
        name: project.label,
        worktrees: project.path === PROJECT_MACHINE_DIRECTORY && state.id !== "unlisted" ? [PROJECT_MACHINE_WORKTREE] : [],
      })),
    }]);
    if (marks) useNodesStore.getState().applyMarks(marks);
    useSessionUIStore.setState({ currentSessionDirectory: PROJECT_MACHINE_WORKTREE });
  } else {
    useSessionUIStore.setState({ currentSessionDirectory: null });
  }
  const projects = state.machine ? [] : [...state.projects].reverse();
  useSessionDisplayStore.setState({ sidebarViewMode: "projects", projectSortOrder: "a-z" });
  useProjectsStore.setState({ projects, activeProjectId: state.projects[0]?.id ?? null });
  useUIStore.setState({ isMobile: state.mobile === true, settingsProjectPath: null });
  selectSettingsTarget(area, state.machine ?? null, state.directory);
}

function Fixture() {
  const { t, setLocale } = useI18n();
  const [state, setState] = useState<ProjectSelectorState>(projectSelectorStates[0]);
  const [ready, setReady] = useState(false);
  const frame = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const projects = useProjectsStore.getState();
    const display = useSessionDisplayStore.getState();
    const ui = useUIStore.getState();
    const nodes = useNodesStore.getState();
    const session = useSessionUIStore.getState();
    const vscode = Object.getOwnPropertyDescriptor(window, "__VSCODE_CONFIG__");
    configure(projectSelectorStates[0]);
    setReady(true);
    return () => {
      selectSettingsTarget("opencode", null, null);
      selectSettingsTarget("library", null, null);
      useProjectsStore.setState(projects);
      useSessionDisplayStore.setState(display);
      useUIStore.setState(ui);
      useNodesStore.setState(nodes);
      useSessionUIStore.setState(session);
      if (vscode) Object.defineProperty(window, "__VSCODE_CONFIG__", vscode);
      else Reflect.deleteProperty(window, "__VSCODE_CONFIG__");
    };
  }, []);

  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    const tag = () => {
      const label = t("settings.shared.projectSelector.switchProjectAria");
      [...element.querySelectorAll("button")].find((button) => button.getAttribute("aria-label") === label)?.setAttribute("data-testid", PROJECT_SELECTOR);
      const search = document.querySelector<HTMLInputElement>(`input[placeholder="${t("settings.shared.projectSelector.searchPlaceholder")}"]`);
      search?.setAttribute("data-testid", `${PROJECT_SELECTOR}-search`);
      const options = document.querySelectorAll('[role="option"], [role="dialog"] button');
      const names = new Map(state.projects.map((project) => [project.label, project.id]));
      names.set(t("settings.common.scope.global"), "machine-only");
      for (const option of options) {
        const id = names.get(option.textContent?.trim());
        if (id) option.setAttribute("data-testid", `${PROJECT_SELECTOR}-item-${id}`);
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    tag();
    return () => observer.disconnect();
  }, [ready, state, t]);

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 16, padding: 16 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
        {projectSelectorStates.map((entry) => <Button key={entry.id} size="xs" data-testid={`${PROJECT_SELECTOR}-state-${entry.id}`} onClick={() => { configure(entry); setState(entry); }}>{entry.id}</Button>)}
        <Button size="xs" data-testid={`${PROJECT_SELECTOR}-arabic`} onClick={() => void setLocale("ar")}>العربية</Button>
      </div>
      <div ref={frame} data-testid={`${PROJECT_SELECTOR}-frame`} dir={state.direction ?? "ltr"} style={{ width: state.width ?? 360 }}>
        {ready ? <SettingsTargetAreaContext.Provider value={state.area ?? "opencode"}>
          <SettingsTargetSelection.Provider value={selectSettingsTarget}>
            <SettingsProjectSelector />
          </SettingsTargetSelection.Provider>
        </SettingsTargetAreaContext.Provider> : null}
      </div>
    </div>
  );
}

export function SettingsProjectSelectorFixture() {
  return <LogoProviders><TooltipProvider><Fixture /></TooltipProvider></LogoProviders>;
}
