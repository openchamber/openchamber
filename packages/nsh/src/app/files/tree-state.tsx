import type { Accessor } from "nsh";

import { useFileNameSearch } from "@/components/layout/sidebarFilesTree/useFileNameSearch";
import { useFileTreeGitMarks } from "@/components/layout/sidebarFilesTree/useFileTreeGitMarks";
import { useFileTreeDialogs } from "@/components/layout/sidebarFilesTree/useFileTreeDialogs";
import { useFileTreeChanges } from "@/components/views/files/useFileTreeChanges";
import { useGuestActions } from "@/hooks/useGuestSurfaces";
import { useRuntimeAPIs } from "@/hooks/useRuntimeAPIs";
import { isBrowserClientRuntime } from "@/lib/desktop";
import { useI18n } from "@/lib/i18n";
import { useDirectoryShowHidden } from "@/lib/directoryShowHidden";
import { useFilesViewShowGitignored } from "@/lib/filesViewShowGitignored";
import { useFilesViewTabsStore } from "@/stores/useFilesViewTabsStore";
import { useGitStatus } from "@/stores/useGitStore";

import { useHook } from "../../state/hooks/use-hook";

const EMPTY_PATHS: string[] = [];

export type FileTreeStateOptions = {
  root: Accessor<string>;
  panelRoot: Accessor<string>;
  refreshDirectory: (directory: string) => Promise<void>;
  directory: Accessor<string>;
  visible: Accessor<boolean>;
  query: Accessor<string>;
  contentSearchActive: Accessor<boolean>;
  onChanges: (directories: readonly string[] | null) => void;
};

function useFileTreeState(options: FileTreeStateOptions) {
  const root = options.root();
  const showHidden = useDirectoryShowHidden();
  const showGitignored = useFilesViewShowGitignored();
  const expandedPaths = useFilesViewTabsStore((state) => (root ? (state.byRoot[root]?.expandedPaths ?? EMPTY_PATHS) : EMPTY_PATHS));
  const selectedPath = useFilesViewTabsStore((state) => (root ? (state.byRoot[root]?.selectedPath ?? null) : null));
  useFileTreeChanges({ root, active: options.visible(), whileInactive: "hold", onChanges: ({ directories }) => options.onChanges(directories) });
  const dialogs = useFileTreeDialogs({ root, panelRoot: options.panelRoot(), selectedPath, refreshDirectory: options.refreshDirectory });
  const nameSearch = useFileNameSearch({
    visible: options.visible(),
    currentDirectory: options.directory(),
    contentSearchActive: options.contentSearchActive(),
    query: options.query(),
    showHidden,
    showGitignored,
  });
  const gitStatus = useGitStatus(options.visible() ? options.directory() : null);
  const marks = useFileTreeGitMarks(gitStatus, root);
  const { runtime } = useRuntimeAPIs();
  const isBrowserClient = isBrowserClientRuntime(runtime.platform);
  const guestActions = useGuestActions();
  const { t } = useI18n();
  return { showHidden, showGitignored, expandedPaths, selectedPath, dialogs, nameSearch, marks, isBrowserClient, guestActions, t };
}

export function createFileTreeState(options: FileTreeStateOptions) {
  return useHook(() => useFileTreeState(options));
}
