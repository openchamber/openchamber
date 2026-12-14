import "../../../../../../src/host/install";

import { Text, View, mount, signal } from "nsh";
import React from "react";

import type { FileNode } from "@/components/views/files/view/fileViewTypes";
import type { DirectoryListResult } from "@/lib/api/types";
import { createWebAPIs } from "@web/api";

import { useFileDirectory } from "../../../../../../src/ported/components/views/files/view/useFileDirectory";
import type { FileDirectoryModules } from "../../../../../../src/ported/components/views/files/view/useFileDirectory";
import { useHook } from "../../../../../../src/state/hooks/use-hook";

// packages/ui's useFileDirectory.test.tsx, hosted by useHook instead of react-dom.
// The path helpers are not admitted yet, so the folders on screen are a fixed answer:
// the test checks what the hook lists, not how fileViewPaths finds them.
const ON_SCREEN = ["/repo/a", "/repo/a/x"];
const modules: FileDirectoryModules = {
  sortNodes: (items: FileNode[]) => items,
  normalizePath: (value: string) => value.replace(/\/+$/, ""),
  isAbsolutePath: (value: string) => value.startsWith("/"),
  expandedFoldersOnScreen: () => ON_SCREEN,
  shouldIgnoreEntryName: () => false,
};

const listed = signal<string[]>([]);
const fileOpen = signal(true);
const noop = () => {};
const expandedPaths = ["/repo/a", "/repo/a/x", "/repo/b/y"];
const scopeKey = JSON.stringify(["local", "/repo"]);

const files = {
  ...createWebAPIs().files,
  listDirectory: async (path: string): Promise<DirectoryListResult> => {
    listed.update((paths) => [...paths, path]);
    return { directory: path, entries: [] };
  },
};

function Tree() {
  useHook(() => {
    const activeFileLoadIdRef = React.useRef(0);
    const loadingFilePathRef = React.useRef<string | null>(null);
    const treeScopeRef = React.useRef(scopeKey);
    useFileDirectory({
      fileDocument: { activeFileLoadIdRef, loadingFilePathRef, setDesktopImageSrc: noop, setFileContent: noop, setFileError: noop, setLoadedFilePath: noop },
      layout: { setShowMobilePageContent: noop, showMobilePageContent: fileOpen() },
      scope: { fileScope: scopeKey, root: "/repo", showGitignored: true, showHidden: true, treeActive: true, treeScope: scopeKey, treeScopeRef },
      tabs: { expandedPaths, removeExpandedPathsByPrefix: noop },
      files,
      modules,
    });
    return null;
  });
  return <View />;
}

function Button(props: { id: string; onPress: () => void }) {
  return (
    <View testID={props.id} role="button" accessibilityLabel={props.id} onPress={props.onPress}>
      <Text>{props.id}</Text>
    </View>
  );
}

mount(() => (
  <View>
    <Tree />
    <Text testID="listed">{[...listed()].sort().join(",") || "none"}</Text>
    <Button id="forget" onPress={() => listed.set([])} />
    <Button id="close-file" onPress={() => fileOpen.set(false)} />
  </View>
));
