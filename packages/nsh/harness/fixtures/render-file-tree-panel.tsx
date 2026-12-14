import { host, signal, Text, View } from "nsh";
import type { Signal } from "nsh";

import { renderFileTreePanel } from "../../src/ui/render-file-tree-panel";
import {
  fileTreePanelCases, fileTreePanelColumns, fileTreePanelCurrentDirectory, fileTreePanelSearch, fileTreePanelStates,
} from "../../src/ui/render-file-tree-panel.states";
import type { FileTreePanelState } from "../../src/ui/render-file-tree-panel.states";
import { probe } from "../probe";

function FixturePanel({ state, showGitignored }: { state: FileTreePanelState; showGitignored: Signal<boolean> }) {
  const query = signal(state.query);
  const selected = signal(state.selected ?? null);
  const error = signal(state.error);
  const loaded = signal(state.loaded);
  const { root, id } = state;
  return renderFileTreePanel({
    fileDirectory: {
      get childrenByDir() { return root && loaded() ? { [root]: [] } : {}; },
      get loadErrorsByDir() {
        const message = error();
        return root && message ? { [root]: message } : {};
      },
      refreshRoot: async () => {
        probe(`${id}-refresh`)();
        error.set(undefined);
        loaded.set(true);
      },
    },
    fileOpening: {
      handleSelectFile: async (node) => {
        selected.set(node);
        probe(`${id}-selected:${node.path}`)();
      },
    },
    fileTreeRendering: {
      renderTree: (path, depth) => state.emptyTree ? null : (
        <View testID={`${id}-tree-child`} class="px-2 py-1">
          <Text class="text-[12.5px] leading-[18px]">{`${path} · ${depth}`}</Text>
        </View>
      ),
    },
    operations: {
      handleOpenDialog: (dialog, data) => probe(`${id}-${dialog}:${data.type}:${data.path}`)(),
    },
    scope: { currentDirectory: fileTreePanelCurrentDirectory, root, treeEnabled: state.enabled },
    search: {
      get debouncedSearchQuery() { return fileTreePanelSearch(state, query()).debouncedSearchQuery; },
      get searching() { return fileTreePanelSearch(state, query()).searching; },
      get searchResults() { return fileTreePanelSearch(state, query()).searchResults; },
      get searchQuery() { return query(); },
      setSearchQuery: (value) => {
        query.set(value);
        probe(`${id}-query:${value}`)();
      },
    },
    tabs: { get selectedFile() { return selected(); } },
    uploads: {
      canUpload: state.canUpload ?? false,
      isUploading: state.uploading ?? false,
      pickFiles: (directory) => probe(`${id}-upload:${directory}`)(),
    },
    get showGitignored() { return showGitignored(); },
    setShowGitignored: (value) => {
      showGitignored.set(value);
      probe(`${id}-gitignored:${value}`)();
    },
    memoryKey: id,
    memoryReady: true,
    testID: id,
  });
}

export function RenderFileTreePanelFixture() {
  const selected = fileTreePanelStates.find(({ id }) => id === host.params.case);
  const states = fileTreePanelCases(selected?.id);
  const showGitignored = signal(selected?.showGitignored ?? false);
  return (
    <View testID="fixture" class="self-start flex-row items-start bg-background text-foreground">
      {fileTreePanelColumns(states).map((column) => (
        <View class="items-start">
          {column.map((state) => (
            <View testID={`${state.id}-frame`} style={{ width: state.width, height: state.height, direction: state.direction }}>
              <FixturePanel state={state} showGitignored={showGitignored} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
