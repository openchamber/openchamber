import { computed } from "nsh";

import type { ProjectEntry } from "@/lib/api/types";
import { useNodesStore } from "@/lib/locations/nodes-store";
import * as MagicPrompts from "@/lib/magicPrompts";
import { useMagicPromptsStore } from "@/stores/useMagicPromptsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { select } from "../../state/bind";
import { MagicPromptsPage } from "../../ui/magic-prompts-page";
import type { MagicPromptApi } from "../../ui/magic-prompts-page";
import { MagicPromptsSidebar } from "../../ui/magic-prompts-sidebar";
import { settingsDirectory } from "./settings-directory";
import { settingsTargetHost } from "./settings-target";

const magicPromptApi: MagicPromptApi = {
  fetchMagicPromptOverrides: MagicPrompts.fetchMagicPromptOverrides,
  fetchMagicPromptScopes: MagicPrompts.fetchMagicPromptScopes,
  getDefaultMagicPromptTemplate: MagicPrompts.getDefaultMagicPromptTemplate,
  getMagicPromptDefinition: MagicPrompts.getMagicPromptDefinition,
  resetAllMagicPromptOverrides: MagicPrompts.resetAllMagicPromptOverrides,
  resetAllScopedMagicPromptOverrides: MagicPrompts.resetAllScopedMagicPromptOverrides,
  resetMagicPromptOverride: MagicPrompts.resetMagicPromptOverride,
  resetScopedMagicPromptOverride: MagicPrompts.resetScopedMagicPromptOverride,
  resolveMagicPromptTemplate: MagicPrompts.resolveMagicPromptTemplate,
  saveMagicPromptOverride: MagicPrompts.saveMagicPromptOverride,
  saveScopedMagicPromptOverride: MagicPrompts.saveScopedMagicPromptOverride,
};

export function MagicPromptsPageHost(props: { testID?: string }) {
  const host = settingsTargetHost("library");
  const legacyDirectory = settingsDirectory();
  const selectedPromptId = select(useMagicPromptsStore, (state) => state.selectedPromptId);
  const nodes = select(useNodesStore, (state) => state.nodes);
  const projects = select(useProjectsStore, (state) => state.projects);
  const directory = computed(() => (host.vscode ? null : host.target().routeDirectory));
  const checkout = computed(() => (host.vscode ? legacyDirectory() : host.target().directory));
  const project = computed((): ProjectEntry | null => {
    const machine = host.target().machine;
    const node = machine ? nodes().get(machine) : undefined;
    const current = checkout();
    if (node) {
      const owner = node.projects.find((entry) => entry.directory === current || (current !== null && entry.worktrees.includes(current)));
      return owner?.projectId ? { id: owner.projectId, label: owner.name, path: owner.path } : null;
    }
    return projects().find((entry) => entry.path === current) ?? null;
  });
  return (
    <MagicPromptsPage
      testID={props.testID}
      api={magicPromptApi}
      selectedPromptId={selectedPromptId()}
      directory={directory()}
      project={project()}
      projectTheme={host.theme()}
    />
  );
}

export function MagicPromptsSidebarHost(props: { onItemSelect?: () => void }) {
  const host = settingsTargetHost("library");
  const selectedPromptId = select(useMagicPromptsStore, (state) => state.selectedPromptId);
  return (
    <>
      <MagicPromptsSidebar
        onItemSelect={props.onItemSelect}
        selectedPromptId={selectedPromptId()}
        setSelectedPromptId={(id) => useMagicPromptsStore.getState().setSelectedPromptId(id)}
        projectSelectorProps={host.projectSelector()}
      />
      {host.dialog}
    </>
  );
}
