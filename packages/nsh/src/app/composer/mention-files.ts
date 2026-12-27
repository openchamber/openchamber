import { computed } from "nsh";

import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { useDirectoryShowHidden } from "@/lib/directoryShowHidden";
import { useFilesViewShowGitignored } from "@/lib/filesViewShowGitignored";
import { truncatePathMiddle } from "@/lib/utils";
import { useConfigStore } from "@/stores/useConfigStore";
import { useFileSearchStore } from "@/stores/useFileSearchStore";
import { useFilesViewTabsStore } from "@/stores/useFilesViewTabsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import type { ComposerAutocompletePopupsProps } from "../../ui/composer-autocomplete-popups";
import type { FileMentionAgent } from "../../ui/file-mention-autocomplete";

type MentionProps = NonNullable<ComposerAutocompletePopupsProps["mentionProps"]>;

const displayPath = (path: string) => truncatePathMiddle(path, { maxLength: 60 });

export function createMentionFiles(directory: () => string) {
  const configAgents = select(useConfigStore, (config) => config.agents);
  const subagents = computed((): FileMentionAgent[] => configAgents()
    .filter((agent) => {
      const extended = agent as typeof agent & { hidden?: boolean; options?: { hidden?: boolean } };
      return extended.hidden !== true && extended.options?.hidden !== true && Boolean(agent.mode) && agent.mode !== "primary";
    })
    .map((agent) => ({ name: agent.name, displayName: agent.displayName, description: agent.description, mode: agent.mode }))
    .sort((a, b) => a.name.localeCompare(b.name)));
  const activeProjectPath = select(useProjectsStore, (store) => store.projects.find((project) => project.id === store.activeProjectId)?.path ?? null);
  const projectRoot = computed(() => {
    const candidate = activeProjectPath() || directory();
    return candidate ? candidate.replace(/\\/g, "/").replace(/\/+$/, "") : null;
  });
  const tabsByRoot = select(useFilesViewTabsStore, (store) => store.byRoot);
  const projectTabs = computed(() => {
    const root = projectRoot();
    return root ? tabsByRoot()[root] ?? null : null;
  });
  const showHidden = useHook(() => useDirectoryShowHidden());
  const showGitignored = useHook(() => useFilesViewShowGitignored());
  const statFile = (filePath: string, statOptions: { directory: string }) =>
    getRegisteredRuntimeAPIs()?.files.statFile?.(filePath, statOptions) ?? Promise.resolve(null);
  const dropStaleRecentPath = (root: string, filePath: string) => useFilesViewTabsStore.getState().removeUnselectedOpenPath(root, filePath);
  const { searchFiles, invalidateDirectory } = useFileSearchStore.getState();

  return computed((): MentionProps => ({
    directory: directory() || undefined,
    subagents: subagents(),
    projectTabs: projectTabs(),
    statFile,
    onStaleRecentPath: dropStaleRecentPath,
    showHidden: showHidden(),
    showGitignored: showGitignored(),
    searchFiles,
    invalidateDirectory,
    displayPath,
  }));
}
