import { computed, Image } from "nsh";
import type { ImageAsset } from "nsh";

import { hasSettingsCheckout } from "@/hooks/useSettingsDirectory";
import { configuredAgentColor } from "@/lib/agentColors";
import { isVSCodeRuntime } from "@/lib/desktop";
import { locationOf } from "@/lib/locations/directoryKey";
import { useNodesStore } from "@/lib/locations/nodes-store";
import type { ProjectEntry } from "@/lib/api/types";
import { PROJECT_ICON_MAP, resolveProjectColor } from "@/lib/projectGlyphs";
import { sessionEvents } from "@/lib/sessionEvents";
import { selectSettingsTarget, useSettingsTarget } from "@/lib/settings/machine-target";
import type { SettingsTargetArea } from "@/lib/settings/machine-target";
import {
  isAgentBuiltIn,
  isAgentHidden,
  isAgentManageable,
  selectAgentsForDirectory,
  selectDisabledAgentsForDirectory,
  useAgentsStore,
} from "@/stores/useAgentsStore";
import { isCommandBuiltIn, selectCommandsForDirectory, useCommandsStore } from "@/stores/useCommandsStore";
import { selectProvidersForDirectory, useConfigStore } from "@/stores/useConfigStore";
import { selectMcpServersForDirectory, useMcpConfigStore } from "@/stores/useMcpConfigStore";
import { useMcpStore } from "@/stores/useMcpStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { selectSkillsForDirectory, useSkillsStore } from "@/stores/useSkillsStore";
import { useUIStore } from "@/stores/useUIStore";

import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { useProjectsInSidebarOrder } from "../../ported/components/session/sidebar/list/useProjectsInSidebarOrder";
import { AgentsPage } from "../../ui/agents-page";
import type { AgentVariantProvider } from "../../ui/agents-page";
import { AgentsSidebar } from "../../ui/agents-sidebar";
import { CommandsPage } from "../../ui/commands-page";
import { CommandsSidebar } from "../../ui/commands-sidebar";
import { icons } from "../../ui/icons";
import { ProjectsSidebar } from "../../ui/projects-sidebar";
import type { SettingsProjectSelectorProps } from "../../ui/settings-project-selector";

type Props = { testID?: string };
type SidebarProps = { onItemSelect?: () => void };

function targetOf(area: SettingsTargetArea) {
  return useHook(() => useSettingsTarget(area));
}

function projectSelector(area: SettingsTargetArea): () => SettingsProjectSelectorProps {
  const target = targetOf(area);
  const projects = select(useProjectsStore, (state) => state.projects);
  const ordered = useHook(() => useProjectsInSidebarOrder(projects()));
  const nodes = select(useNodesStore, (state) => state.nodes);
  return () => {
    const current = target();
    const node = current.machine ? nodes().get(current.machine) : undefined;
    const checkout = (path: string) => ({ id: path, path, label: node?.projects.find((project) => project.directory === path)?.name || locationOf(path).path });
    const choices = current.machine
      ? [...new Set(current.directories)].map(checkout)
      : ordered().filter((project) => locationOf(project.path).kind === "local");
    return {
      area,
      target: current,
      projectChoices: choices,
      activeCheckout: current.directory ? choices.find((project) => project.path === current.directory) ?? checkout(current.directory) : undefined,
      onSelectTarget: selectSettingsTarget,
      isVSCode: isVSCodeRuntime(),
    };
  };
}

export function CommandsPageHost(props: Props) {
  const target = targetOf("opencode");
  const store = select(useCommandsStore, (state) => state);
  return (
    <CommandsPage
      testID={props.testID}
      commandsStore={store()}
      settingsDirectory={target().routeDirectory}
      hasSettingsCheckout={hasSettingsCheckout(target().routeDirectory)}
    />
  );
}

export function CommandsSidebarHost(props: SidebarProps) {
  const target = targetOf("opencode");
  const directory = () => target().routeDirectory;
  const commands = computed(() => useCommandsStore((state) => selectCommandsForDirectory(state, directory())));
  const skills = computed(() => useSkillsStore((state) => selectSkillsForDirectory(state, directory())));
  const selected = select(useCommandsStore, (state) => state.selectedCommandName);
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const selector = projectSelector("opencode");
  const store = useCommandsStore.getState();
  return (
    <CommandsSidebar
      onItemSelect={props.onItemSelect}
      commands={commands()}
      skills={skills()}
      selectedCommandName={selected()}
      settingsDirectory={directory()}
      setSelectedCommand={store.setSelectedCommand}
      setCommandDraft={store.setCommandDraft}
      createCommand={store.createCommand}
      deleteCommand={store.deleteCommand}
      loadCommands={store.loadCommands}
      loadSkills={useSkillsStore.getState().loadSkills}
      isBuiltIn={isCommandBuiltIn}
      isMobile={isMobile()}
      projectSelectorProps={selector()}
      renameSuccessMessage={(name) => `Command renamed to "${name}"`}
    />
  );
}

export function AgentsPageHost(props: Props) {
  const target = targetOf("opencode");
  const directory = () => target().routeDirectory;
  // SAFETY: a catalog model carries id, modelID and its variants list, the fields AgentVariantProvider names, as React's AgentsPage casts the same selection.
  const providers = computed(() => useConfigStore((state) => selectProvidersForDirectory(state, directory())) as AgentVariantProvider[]);
  const agents = computed(() => useAgentsStore((state) => selectAgentsForDirectory(state, directory())));
  const selectedName = select(useAgentsStore, (state) => state.selectedAgentName);
  const draft = select(useAgentsStore, (state) => state.agentDraft);
  const selectedAgent = computed(() => {
    const name = selectedName();
    return name ? useAgentsStore((state) => state.getAgentByName(name, directory())) ?? null : null;
  });
  const mcpServers = computed(() => useMcpConfigStore((state) => selectMcpServersForDirectory(state, directory())));
  const mcpStatus = computed(() => useMcpStore((state) => state.getStatusForDirectory(directory())));
  const store = useAgentsStore.getState();
  return (
    <AgentsPage
      testID={props.testID}
      settingsDirectory={directory()}
      projectScopeAvailable={hasSettingsCheckout(directory())}
      providers={providers()}
      agents={agents()}
      selectedAgentName={selectedName()}
      selectedAgent={selectedAgent()}
      agentDraft={draft()}
      setAgentDraft={store.setAgentDraft}
      setSelectedAgent={store.setSelectedAgent}
      fetchAgentEntity={store.fetchAgentEntity}
      createAgent={store.createAgent}
      updateAgent={store.updateAgent}
      fetchAgentPermissions={store.fetchAgentPermissions}
      loadMcpConfigs={useMcpConfigStore.getState().loadMcpConfigs}
      mcpServers={mcpServers()}
      mcpStatus={mcpStatus()}
      configuredAgentColor={configuredAgentColor}
    />
  );
}

export function AgentsSidebarHost(props: SidebarProps) {
  const target = targetOf("opencode");
  const directory = () => target().routeDirectory;
  const agents = computed(() => useAgentsStore((state) => selectAgentsForDirectory(state, directory())).map((agent) => ({
    ...agent,
    builtIn: isAgentBuiltIn(agent),
    manageable: isAgentManageable(agent),
    isHidden: isAgentHidden(agent),
  })));
  const disabled = computed(() => useAgentsStore((state) => selectDisabledAgentsForDirectory(state, directory())));
  const selected = select(useAgentsStore, (state) => state.selectedAgentName);
  const selector = projectSelector("opencode");
  const isMobile = select(useUIStore, (state) => state.isMobile);
  return (
    <AgentsSidebar
      onItemSelect={props.onItemSelect}
      agents={agents()}
      disabledAgents={disabled()}
      selectedAgentName={selected()}
      directory={directory()}
      actions={useAgentsStore.getState()}
      projectSelector={selector()}
      hasFinePointer={!isMobile()}
    />
  );
}

const ICON_ASSETS: Readonly<Record<string, ImageAsset>> = icons;

function ProjectGlyph(props: { project: ProjectEntry; selected: boolean }) {
  const glyph = (props.project.icon && PROJECT_ICON_MAP[props.project.icon]) || "folder";
  const color = resolveProjectColor(props.project.color);
  return (
    <Image
      src={Object.hasOwn(ICON_ASSETS, glyph) ? ICON_ASSETS[glyph] : icons.folder}
      class={`size-4 shrink-0 tint-current ${props.selected ? "text-foreground" : "text-muted-foreground"}`}
      style={color ? { tintColor: color } : undefined}
    />
  );
}

export function ProjectsSidebarHost(props: SidebarProps) {
  const projects = select(useProjectsStore, (state) => state.projects);
  const ordered = useHook(() => useProjectsInSidebarOrder(projects()));
  return (
    <ProjectsSidebar
      onItemSelect={props.onItemSelect}
      projects={ordered()}
      vscode={isVSCodeRuntime()}
      onAddProject={() => sessionEvents.requestDirectoryDialog()}
      renderProjectIcon={(project, selected) => <ProjectGlyph project={project} selected={selected} />}
    />
  );
}
