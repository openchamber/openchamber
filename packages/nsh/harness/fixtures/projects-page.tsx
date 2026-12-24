import { cleanup, signal, View } from "nsh";

import type { ProjectSettingsTab } from "@/components/sections/projects/projectSettingsTabs";
import type { ProjectSetupState } from "@/components/sections/projects/useProjectSetup";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";

import { probe } from "../probe";
import { applyLocale, locale, showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { ProjectsPage } from "../../src/ui/projects-page";
import { fixtureProjects, projectsPageStates, setupFor, setupWith, type PageState } from "../../src/ui/projects-page.states";

function Fixture({ state }: { state: PageState }) {
  const projects = useProjectsStore.getState();
  const ui = useUIStore.getState();
  const tab = signal<ProjectSettingsTab>(state.tab);
  const localized = signal(state.variant !== "rtl");
  if (state.variant === "rtl") {
    let active = true;
    const previous = locale();
    void showLocale("ar").then((ready) => { if (active) localized.set(ready); });
    cleanup(() => {
      active = false;
      applyLocale(previous);
    });
  }
  const setups = signal(new Map(fixtureProjects.map(({ path }) => [path, setupFor(path)])));
  let resumeWrite: (() => void) | undefined;
  let writes = 0;
  const setupState = (path: string): ProjectSetupState => ({
    load: { state: "ready", setup: setupWith(setups().get(path) ?? []) },
    reload: async () => {},
    write: {
      personalActions: async () => true, sharedActions: async () => true, hiddenSharedActionIds: async () => true,
      personalTeardownCommands: async () => true, sharedTeardownCommands: async () => true, sharedCommands: async () => true,
      personalCommands: async (commands) => {
        writes += 1;
        probe(`write:${path}:${commands.join("|")}`)();
        if (state.variant === "worktrees" && writes === 1) await new Promise<void>((resolve) => { resumeWrite = resolve; });
        setups.update((previous) => new Map(previous).set(path, commands));
        return true;
      },
    },
  });
  useProjectsStore.setState({
    projects: state.variant === "empty" ? [] : fixtureProjects,
    removeProject: (id) => { probe(`close:${id}`)(); },
    updateProjectMeta: (id, data) => {
      probe(`identity:${id}:${data.label}`)();
      useProjectsStore.setState((current) => ({ projects: current.projects.map((project) => project.id === id ? { ...project, color: data.color } : project) }));
      probe(`color:${id}:${data.color}`)();
    },
  });
  useUIStore.setState({
    settingsProjectsSelectedId: state.selected,
    isMobile: state.mobile,
    setWorktreesPageProjectId: (id) => { probe(`worktrees:${id}`)(); },
    setSettingsDialogOpen: (open) => { probe(`settings:${open}`)(); },
  });
  cleanup(() => {
    resumeWrite?.();
    useProjectsStore.setState(projects);
    useUIStore.setState(ui);
  });
  return (
    <View testID="fixture" class="min-h-0 flex-1 items-start bg-background p-4">
      <View testID={`${state.id}-frame`} class="min-h-0 flex-1" style={{ width: state.width, direction: state.variant === "rtl" ? "rtl" : "ltr" }}>
        {state.variant === "worktrees" ? (
          <View class="flex-row gap-2">
            <Button testID={`${state.id}-alpha`} label="Switch to Alpha" onPress={() => useUIStore.getState().setSettingsProjectsSelectedId("alpha")} />
            <Button testID={`${state.id}-beta`} label="Switch to Beta" onPress={() => useUIStore.getState().setSettingsProjectsSelectedId("beta")} />
            <Button testID={`${state.id}-finish`} label="Finish the pending write" onPress={() => resumeWrite?.()} />
          </View>
        ) : null}
        {() => localized() ? <ProjectsPage testID={state.id} isMobile={state.mobile} tab={tab()} onTabChange={(next) => tab.set(next)} setupState={(project) => setupState(project.path)} /> : null}
      </View>
    </View>
  );
}

export function ProjectsPageFixture() {
  return <Fixture state={projectsPageStates[0]} />;
}

export const projectsPageFixtures = projectsPageStates.slice(1).map((state) => [state.id, () => <Fixture state={state} />] as const);
