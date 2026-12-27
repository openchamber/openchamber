import { computed, Image, platform } from "nsh";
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

import { select, track } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { useProjectsInSidebarOrder } from "../../ported/components/session/sidebar/list/useProjectsInSidebarOrder";
import { AgentsPage } from "../../ui/agents-page";
import type { AgentVariantProvider } from "../../ui/agents-page";
import { AgentsSidebar } from "../../ui/agents-sidebar";
import { CommandsPage } from "../../ui/commands-page";
import type { CommandsStoreView } from "../../ui/commands-page";
import { CommandsSidebar } from "../../ui/commands-sidebar";
import { customColor, cx, tokenTextClass } from "../../ui/class-names";
import { icons } from "../../ui/icons";
import { ProjectsSidebar } from "../../ui/projects-sidebar";
import type { SettingsProjectSelectorProps } from "../../ui/settings-project-selector";

type Props = { testID?: string };
type SidebarProps = { onItemSelect?: () => void };

const pointerFine = platform.idiom !== "phone" && platform.idiom !== "pad";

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

function openCodeDirectory() {
  const target = targetOf("opencode");
  return computed(() => target().routeDirectory);
}

export function CommandsPageHost(props: Props) {
  const directory = openCodeDirectory();
  const selected = select(useCommandsStore, (state) => state.selectedCommandName);
  const draft = select(useCommandsStore, (state) => state.commandDraft);
  const commands = select(useCommandsStore, (state) => selectCommandsForDirectory(state, directory()));
  const { createCommand, updateCommand, setCommandDraft, setSelectedCommand } = useCommandsStore.getState();
  const store: CommandsStoreView = {
    get selectedCommandName() { return selected(); },
    get commandDraft() { return draft(); },
    get commands() { return commands(); },
    getCommandByName: (name) => commands().find((command) => command.name === name),
    createCommand,
    updateCommand,
    setCommandDraft,
    setSelectedCommand,
  };
  return (
    <CommandsPage
      testID={props.testID}
      commandsStore={store}
      settingsDirectory={directory()}
      hasSettingsCheckout={hasSettingsCheckout(directory())}
    />
  );
}

export function CommandsSidebarHost(props: SidebarProps) {
  const directory = openCodeDirectory();
  const commands = select(useCommandsStore, (state) => selectCommandsForDirectory(state, directory()));
  const skills = select(useSkillsStore, (state) => selectSkillsForDirectory(state, directory()));
  const selected = select(useCommandsStore, (state) => state.selectedCommandName);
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
      isMobile={!pointerFine}
      projectSelectorProps={selector()}
      renameSuccessMessage={(name) => `Command renamed to "${name}"`}
    />
  );
}

export function AgentsPageHost(props: Props) {
  const directory = openCodeDirectory();
  // SAFETY: a catalog model carries id, modelID and its variants list, the fields AgentVariantProvider names, as React's AgentsPage casts the same selection.
  const providers = select(useConfigStore, (state) => selectProvidersForDirectory(state, directory()) as AgentVariantProvider[]);
  const agents = select(useAgentsStore, (state) => selectAgentsForDirectory(state, directory()));
  const selectedName = select(useAgentsStore, (state) => state.selectedAgentName);
  const draft = select(useAgentsStore, (state) => state.agentDraft);
  const selectedAgent = computed(() => {
    const name = selectedName();
    return name ? track(useAgentsStore).getAgentByName(name, directory()) ?? null : null;
  });
  const mcpServers = select(useMcpConfigStore, (state) => selectMcpServersForDirectory(state, directory()));
  const mcpStatus = select(useMcpStore, (state) => state.getStatusForDirectory(directory()));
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
  const directory = openCodeDirectory();
  const agents = computed(() => selectAgentsForDirectory(track(useAgentsStore), directory()).map((agent) => ({
    ...agent,
    builtIn: isAgentBuiltIn(agent),
    manageable: isAgentManageable(agent),
    isHidden: isAgentHidden(agent),
  })));
  const disabled = select(useAgentsStore, (state) => selectDisabledAgentsForDirectory(state, directory()));
  const selected = select(useAgentsStore, (state) => state.selectedAgentName);
  const selector = projectSelector("opencode");
  return (
    <AgentsSidebar
      onItemSelect={props.onItemSelect}
      agents={agents()}
      disabledAgents={disabled()}
      selectedAgentName={selected()}
      directory={directory()}
      actions={useAgentsStore.getState()}
      projectSelector={selector()}
      hasFinePointer={pointerFine}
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
      class={cx("size-4 shrink-0 tint-current", tokenTextClass(color) ?? (props.selected ? "text-foreground" : "text-muted-foreground"))}
      style={{ tintColor: customColor(color) }}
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
