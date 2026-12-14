import React from "react";

import type * as ZoneInteractiveContext from "@/components/layout/zoneInteractiveContext";
import type * as FileViewPaths from "@/components/views/files/view/fileViewPaths";
import type * as UseEffectiveDirectory from "@/hooks/useEffectiveDirectory";
import type * as DirectoryShowHidden from "@/lib/directoryShowHidden";
import type * as FilesViewShowGitignored from "@/lib/filesViewShowGitignored";
import type * as UseDraftRemoteTarget from "@/lib/locations/useDraftRemoteTarget";
import { panelContentDirectory } from "@/lib/spaces/space-creation-requests";
import type * as GitStore from "@/stores/useGitStore";

export type FileScopeModules =
  & Pick<typeof ZoneInteractiveContext, "useZoneInteractive">
  & Pick<typeof GitStore, "useGitStatus" | "useGitStore">
  & Pick<typeof DirectoryShowHidden, "useDirectoryShowHidden">
  & Pick<typeof FilesViewShowGitignored, "useFilesViewShowGitignored">
  & Pick<typeof UseEffectiveDirectory, "useEffectiveDirectory">
  & Pick<typeof UseDraftRemoteTarget, "useDraftRemoteTarget">
  & Pick<typeof FileViewPaths, "normalizePath">;

export function useFileScope({ isMobile, visible, modules }: {
  isMobile: boolean;
  visible: boolean;
  modules: FileScopeModules;
}) {
  const { useZoneInteractive, useGitStatus, useGitStore, useDirectoryShowHidden, useFilesViewShowGitignored, useEffectiveDirectory, useDraftRemoteTarget, normalizePath } = modules;
  const showHidden = useDirectoryShowHidden();
  const showGitignored = useFilesViewShowGitignored();
  const zoneInteractive = useZoneInteractive();

  const panelDirectory = useEffectiveDirectory() ?? "";
  const currentDirectory = panelContentDirectory(useDraftRemoteTarget(), panelDirectory) ?? "";
  const root = normalizePath(currentDirectory.trim());
  const panelRoot = normalizePath(panelDirectory.trim());
  const treeEnabled = isMobile;
  const treeActive = treeEnabled && visible;
  const runtimeKey = useGitStore((state) => state.runtimeKey);
  const fileScope = JSON.stringify([runtimeKey, root]);
  const fileScopeRef = React.useRef(fileScope);
  fileScopeRef.current = fileScope;
  const treeScope = JSON.stringify([runtimeKey, root, showHidden, showGitignored]);
  const treeScopeRef = React.useRef(treeScope);
  treeScopeRef.current = treeScope;
  const gitStatus = useGitStatus(treeActive ? currentDirectory : null);

  return { showHidden, showGitignored, zoneInteractive, currentDirectory, root, panelRoot, treeEnabled, treeActive, runtimeKey, fileScope, fileScopeRef, treeScope, treeScopeRef, gitStatus };
}
