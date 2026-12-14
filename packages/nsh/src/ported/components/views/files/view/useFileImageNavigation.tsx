import React from "react";

import { imageNeighborsOf } from "@/components/views/files/imageNeighbors";
import type { ImageNeighbor } from "@/components/views/files/previews/ImageArtifact";
import type { getParentDirectoryPath } from "@/components/views/files/view/fileViewPaths";
import type { FileNode } from "@/components/views/files/view/fileViewTypes";
import type { useFileDirectory } from "@/components/views/files/view/useFileDirectory";
import type { useFileScope } from "@/components/views/files/view/useFileScope";
import type { useFileTabs } from "@/components/views/files/view/useFileTabs";
import type { useRuntimeAPIs } from "@/hooks/useRuntimeAPIs";
import { opencodeClient } from "@/lib/opencode/client";
import { useUIStore } from "@/stores/useUIStore";

import type { useFileImageFullscreen } from "./useFileImageFullscreen";
import type { useFileKinds } from "./useFileKinds";

export type FileImageNavigationModules = {
  getParentDirectoryPath: typeof getParentDirectoryPath;
};

export const imageFolderOf = ({ visible, selectedPath, isSelectedImage, isSvgSource, fullscreenOpen, parentOf }: {
  visible: boolean;
  selectedPath: string | null;
  isSelectedImage: boolean;
  isSvgSource: boolean;
  fullscreenOpen: boolean;
  parentOf: (path: string) => string;
}): string => {
  const showsImage = isSelectedImage && (!isSvgSource || fullscreenOpen);
  return visible && selectedPath && showsImage ? parentOf(selectedPath) : "";
};

export const imageNeighborsIn = (
  entries: readonly FileNode[],
  selectedPath: string,
  open: (node: FileNode) => void,
): { previous: ImageNeighbor; next: ImageNeighbor } | null => {
  const neighbors = imageNeighborsOf(entries, selectedPath);
  if (!neighbors) return null;
  const toNeighbor = (node: FileNode): ImageNeighbor => ({ name: node.name, open: () => open(node) });
  return { previous: toNeighbor(neighbors.previous), next: toNeighbor(neighbors.next) };
};

export function useFileImageNavigation({ fileDirectory, fileKinds, imageFullscreen, scope, tabs, files, visible, modules }: {
  fileDirectory: Pick<ReturnType<typeof useFileDirectory>, "mapDirectoryEntries">;
  fileKinds: Pick<ReturnType<typeof useFileKinds>, "isSelectedImage" | "isSvgSource">;
  imageFullscreen: Pick<ReturnType<typeof useFileImageFullscreen>, "open">;
  scope: Pick<ReturnType<typeof useFileScope>, "panelRoot" | "showGitignored" | "treeScope" | "treeScopeRef">;
  tabs: Pick<ReturnType<typeof useFileTabs>, "selectedFile" | "selectedFilePath">;
  files: Pick<ReturnType<typeof useRuntimeAPIs>["files"], "listDirectory">;
  visible: boolean;
  modules: FileImageNavigationModules;
}) {
  const { mapDirectoryEntries } = fileDirectory;
  const { isSelectedImage, isSvgSource } = fileKinds;
  const { panelRoot, showGitignored, treeScope, treeScopeRef } = scope;
  const { selectedFile, selectedFilePath } = tabs;
  const { getParentDirectoryPath } = modules;
  const imageFolder = imageFolderOf({
    visible,
    selectedPath: selectedFile?.path ?? null,
    isSelectedImage,
    isSvgSource,
    fullscreenOpen: imageFullscreen.open,
    parentOf: getParentDirectoryPath,
  });
  const [imageFolderListing, setImageFolderListing] = React.useState<{ scope: string; folder: string; readFor: string; entries: FileNode[] } | null>(null);
  const imageFolderListingCurrent = Boolean(imageFolder && imageFolderListing?.scope === treeScope && imageFolderListing.folder === imageFolder);
  const imageFolderHasSelected = Boolean(imageFolderListingCurrent && imageFolderListing?.entries.some((entry) => entry.path === selectedFilePath));
  const imageFolderNeedsRead = Boolean(imageFolder) && !(imageFolderListingCurrent && imageFolderListing?.readFor === selectedFilePath);
  React.useEffect(() => {
    if (!imageFolderNeedsRead) return;
    let cancelled = false;
    const scope = treeScope;
    const folder = imageFolder;
    const readFor = selectedFilePath;
    const respectGitignore = !showGitignored;
    const read = files.listDirectory
      ? files.listDirectory(folder, { respectGitignore }).then((result) => result.entries)
      : opencodeClient.listLocalDirectory(folder, { respectGitignore });
    read.then((entries) => {
      if (cancelled || treeScopeRef.current !== scope) return;
      setImageFolderListing({ scope, folder, readFor, entries: mapDirectoryEntries(folder, entries) });
    }).catch((error) => {
      if (!cancelled) console.warn("Failed to list the image folder:", error);
    });
    return () => {
      cancelled = true;
    };
  }, [files, imageFolder, imageFolderNeedsRead, mapDirectoryEntries, selectedFilePath, showGitignored, treeScope]);
  const imageNeighbors = React.useMemo(() => {
    if (!imageFolderHasSelected || !imageFolderListing || !panelRoot) return null;
    return imageNeighborsIn(imageFolderListing.entries, selectedFilePath, (node) => {
      useUIStore.getState().openContextFile(panelRoot, node.path, { preview: true });
    });
  }, [imageFolderHasSelected, imageFolderListing, panelRoot, selectedFilePath]);

  return { imageNeighbors };
}
