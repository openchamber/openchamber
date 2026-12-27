import { cleanup, effect, host, keymap, signal, View } from "nsh";

import type { ProjectSettingsTab } from "@/components/sections/projects/projectSettingsTabs";
import type { ProjectSetupState } from "@/components/sections/projects/useProjectSetup";
import type { ProjectEnvironment } from "@/lib/environmentApi";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";

import { probe } from "../probe";
import { applyLocale, locale, showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import type { ProjectEnvironmentApi } from "../../src/ui/project-environment-section";
import type { ProjectSetupWrites } from "../../src/ui/project-general-tab";
import { ProjectsPage } from "../../src/ui/projects-page";
import { fixtureProjects, projectsPageStates, setupFor, setupWith, type PageState } from "../../src/ui/projects-page.states";

const teamAction = (path: string) => ({ id: "team", name: `Team check ${path}`, command: "make check" });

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
  const teamActions = signal(new Map(fixtureProjects.map(({ path }) => [path, [teamAction(path)]])));
  const selectableProject = () => state.variant === "worktrees";
  const setupOf = (path: string) => {
    const setup = setupWith(setups().get(path) ?? []);
    return selectableProject() ? { ...setup, shared: { ...setup.shared, projectActions: teamActions().get(path) ?? [] } } : setup;
  };
  effect(() => {
    if (!selectableProject()) return;
    const select = keymap.bind("mod+shift+b", () => useUIStore.getState().setSettingsProjectsSelectedId("beta"), { when: "always", overFocused: true });
    const remove = keymap.bind("mod+shift+x", () => useProjectsStore.setState({ projects: fixtureProjects.slice(1) }), { when: "always", overFocused: true });
    return () => {
      select();
      remove();
    };
  });
  let resumeWrite: (() => void) | undefined;
  let writes = 0;
  const heldEnvironment = host.params.environment === "held";
  const environment: ProjectEnvironment = { names: [], command: null, secrets: [], agents: true, status: null };
  const environmentApi: ProjectEnvironmentApi = {
    fetchProjectEnvironment: async () => environment,
    reloadProjectEnvironment: async (id) => {
      probe(`environment:reload:${id}`)();
      return environment;
    },
    updateProjectEnvironment: async (id, patch) => {
      probe(`environment:update:${id}`)();
      await new Promise<void>((resolve) => { resumeWrite = resolve; });
      return { ...environment, command: patch.command ?? null };
    },
  };
  const setupState = (path: string): ProjectSetupState => ({
    load: { state: "ready", setup: setupOf(path) },
    reload: async () => {},
    write: {
      personalActions: async () => true, hiddenSharedActionIds: async () => true,
      sharedTeardownCommands: async () => true, sharedCommands: async () => true,
      sharedActions: async (actions) => {
        probe(`write:${path}:actions:${actions.length}`)();
        if (host.params.actions === "held") await new Promise<void>((resolve) => { resumeWrite = resolve; });
        teamActions.update((previous) => new Map(previous).set(path, actions.map(({ id, name, command }) => ({ id, name, command }))));
        probe(`landed:${path}:actions`)();
        return true;
      },
      personalTeardownCommands: async (commands) => {
        probe(`write:${path}:teardown:${commands.join("|")}`)();
        return true;
      },
      personalCommands: async (commands) => {
        writes += 1;
        probe(`write:${path}:${commands.join("|")}`)();
        if (state.variant === "worktrees" && writes === 1) await new Promise<void>((resolve) => { resumeWrite = resolve; });
        setups.update((previous) => new Map(previous).set(path, commands));
        probe(`landed:${path}`)();
        return true;
      },
    },
  });
  const setupWrites: ProjectSetupWrites = {
    updateProjectSetup: async (project, patch) => {
      probe(`write:${project.path}:create:${patch.createWorktreeCommand ?? ""}`)();
      return true;
    },
    updateSharedProjectSetup: async (project, patch) => {
      probe(`write:${project.path}:plans:${patch.plansDir ?? ""}`)();
      return true;
    },
  };
  const shown = () => {
    const all = useProjectsStore((store) => store.projects);
    return all.find(({ id }) => id === useUIStore((store) => store.settingsProjectsSelectedId)) ?? all[0];
  };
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
        {state.variant === "worktrees" || heldEnvironment ? (
          <View class="flex-row gap-2">
            <Button testID={`${state.id}-alpha`} label="Switch to Alpha" onPress={() => useUIStore.getState().setSettingsProjectsSelectedId("alpha")} />
            <Button testID={`${state.id}-beta`} label="Switch to Beta" onPress={() => useUIStore.getState().setSettingsProjectsSelectedId("beta")} />
            <Button testID={`${state.id}-finish`} label="Finish the pending write" onPress={() => resumeWrite?.()} />
            <View testID={`${state.id}-beta-on-hover`} class="h-8 w-8" onMouseEnter={() => useUIStore.getState().setSettingsProjectsSelectedId("beta")} />
            <View testID={`${state.id}-finish-on-hover`} class="h-8 w-8" onMouseEnter={() => resumeWrite?.()} />
          </View>
        ) : null}
        {() => localized() ? <ProjectsPage testID={state.id} isMobile={state.mobile} tab={tab()} onTabChange={(next) => tab.set(next)} setupState={(project) => setupState((selectableProject() ? shown() : project).path)} panel={heldEnvironment ? { environmentApi } : selectableProject() ? { setupWrites } : undefined} /> : null}
      </View>
    </View>
  );
}

export function ProjectsPageFixture() {
  return <Fixture state={projectsPageStates[0]} />;
}

export const projectsPageFixtures = projectsPageStates.slice(1).map((state) => [state.id, () => <Fixture state={state} />] as const);
