import React from 'react';
import { useZoneInteractive } from '@/components/layout/zoneInteractiveContext';
import { useGitStatus, useGitStore } from '@/stores/useGitStore';
import { useDirectoryShowHidden } from '@/lib/directoryShowHidden';
import { useFilesViewShowGitignored } from '@/lib/filesViewShowGitignored';
import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { useDraftRemoteTarget } from '@/lib/locations/useDraftRemoteTarget';
import { panelContentDirectory } from '@/lib/spaces/space-creation-requests';
import { normalizePath } from './fileViewPaths';
import { type FilesViewProps } from './fileViewTypes';

export function useFileScope({ isMobile, visible, place, parked }: Pick<FilesViewProps, 'place'> & {
  isMobile: boolean;
  visible: boolean;
  parked: boolean;
}) {
  const showHidden = useDirectoryShowHidden();
  const showGitignored = useFilesViewShowGitignored();
  const zoneInteractive = useZoneInteractive();

  const followedDirectory = useEffectiveDirectory() ?? '';
  const followedContent = panelContentDirectory(useDraftRemoteTarget(), followedDirectory) ?? '';
  const { panelDirectory, contentDirectory: currentDirectory } = place ?? { panelDirectory: followedDirectory, contentDirectory: followedContent };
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

  return { parked, showHidden, showGitignored, zoneInteractive, currentDirectory, root, panelRoot, treeEnabled, treeActive, runtimeKey, fileScope, fileScopeRef, treeScope, treeScopeRef, gitStatus };
}
