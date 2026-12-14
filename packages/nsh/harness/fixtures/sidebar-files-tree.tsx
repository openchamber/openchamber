import { effect, host, keymap, signal, Storage, View } from "nsh";

import type { FileNode } from "@/components/layout/sidebarFilesTree/fileNode";
import { useUIStore } from "@/stores/useUIStore";

import { showLocale } from "../../src/lib/i18n";
import type { SidebarFileScope } from "../../src/ui/sidebar-files-tree";
import { SidebarFilesTree } from "../../src/ui/sidebar-files-tree";
import { SIDEBAR_FILES_ROOT, SIDEBAR_FILES_HEIGHT, SIDEBAR_FILES_ERROR, SIDEBAR_FILES_SPACE, SIDEBAR_FILES_SPACE_FILE, sidebarFilesStateOf, sidebarFilesEntriesOf, SIDEBAR_FILES_QUERY, sidebarFilesSearchHit } from "../../src/ui/sidebar-files-tree.states";

export function SidebarFilesTreeFixture() {
  const state = sidebarFilesStateOf(String(host.params.state ?? ""));
  if (state.locale) void showLocale(state.locale);
  const preparing = signal(state.preparing);
  const query = signal(state.search ? SIDEBAR_FILES_QUERY : "");
  const expanded = signal(state.expanded);
  const selectedPath = signal(state.selected);
  const listed = signal<string[]>([]);
  effect(() => { void Storage.setItem("listed", JSON.stringify(listed())); });
  const nodes = (dir: string) => sidebarFilesEntriesOf(state, dir)
    .filter(({ name }) => !name.startsWith(".") && name !== "node_modules")
    .map(({ name, path, isDirectory }): FileNode => ({ name, path, type: isDirectory ? "directory" : "file", extension: isDirectory ? undefined : name.split(".").at(-1) }))
    .sort((a, b) => a.type === b.type ? a.name.localeCompare(b.name) : a.type === "directory" ? -1 : 1);
  keymap.bind("ctrl+r", () => {
    if (!preparing()) return;
    preparing.set(false);
  }, { when: "always", overFocused: true });
  const listing = ({ directory: root }: SidebarFileScope) => {
    const childrenByDir = new Map<string, FileNode[]>();
    const loadErrorsByDir = new Map<string, string>();
    if (state.listing === "error") loadErrorsByDir.set(root, SIDEBAR_FILES_ERROR);
    else if (state.visible !== false && state.listing !== "loading") {
      if (!listed().includes(root)) listed.update((paths) => [...paths, root]);
      childrenByDir.set(root, root === SIDEBAR_FILES_SPACE ? [{ name: "logo.png", path: SIDEBAR_FILES_SPACE_FILE, type: "file", extension: "png" }] : nodes(root));
      for (const dir of expanded()) {
        if (state.listing === "child-error") loadErrorsByDir.set(dir, SIDEBAR_FILES_ERROR);
        else childrenByDir.set(dir, nodes(dir));
      }
    }
    return { childrenByDir: Object.fromEntries(childrenByDir), loadErrorsByDir: Object.fromEntries(loadErrorsByDir), refreshRoot: async () => undefined, refreshDirectory: async () => undefined };
  };
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={{ width: state.width, height: SIDEBAR_FILES_HEIGHT, direction: state.direction }}>
      <SidebarFilesTree
        testID={state.id}
        draftSpace={state.preparing ? preparing() ? { kind: "preparing" } : { kind: "ready", directory: SIDEBAR_FILES_SPACE } : null}
        visible={state.visible}
        panelDirectory={SIDEBAR_FILES_ROOT}
        listingOf={listing}
        searchQuery={query()}
        onSearchQueryChange={query.set}
        nameSearch={{
          searching: query() === SIDEBAR_FILES_QUERY && state.search === "loading",
          searchResults: query() === SIDEBAR_FILES_QUERY && state.search === "results" ? [{ ...sidebarFilesSearchHit, type: "file" }] : [],
        }}
        files={{ createDirectory: async (path) => ({ success: true, path }) }}
        expandedPaths={expanded()}
        selectedPath={selectedPath()}
        onCollapseAll={() => expanded.set([])}
        onToggleDirectory={(path) => expanded.update((list) => list.includes(path) ? list.filter((entry) => entry !== path) : [...list, path])}
        opening={{
          openedMatch: null,
          openMatch: async () => undefined,
          openFile: async ({ panelDirectory }, { path }, options) => {
            selectedPath.set(path);
            const ui = useUIStore.getState();
            ui.openContextFile(panelDirectory, path, { preview: !options?.pin });
            const panels = useUIStore.getState().contextPanelByDirectory;
            const filePaths = (dir: string) => panels[dir]?.tabs.filter((tab) => tab.mode === "file").map((tab) => tab.targetPath) ?? [];
            await Storage.setItem("panel-files", JSON.stringify({ project: filePaths(SIDEBAR_FILES_ROOT), space: filePaths(SIDEBAR_FILES_SPACE) }));
          },
        }}
      />
    </View>
  );
}
