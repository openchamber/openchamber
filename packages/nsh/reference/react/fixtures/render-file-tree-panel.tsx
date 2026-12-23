import { useRef, useState } from "react";

import "@/lib/persistence";
import { renderFileTreePanel } from "@/components/views/files/view/renderFileTreePanel";
import { setFilesViewShowGitignored } from "@/lib/filesViewShowGitignored";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { fileTreePanelCases, fileTreePanelColumns, fileTreePanelCurrentDirectory, fileTreePanelSearch } from "../../../src/ui/render-file-tree-panel.states";
import type { FileTreePanelState } from "../../../src/ui/render-file-tree-panel.states";
import { Tag, Tagger } from "./tag";

function FixturePanel({ state }: { state: FileTreePanelState }) {
  const { t } = useI18n();
  const [query, setSearchQuery] = useState(state.query);
  const [selectedFile, select] = useState(state.selected ?? null);
  const [error, setError] = useState(state.error);
  const [loaded, setLoaded] = useState(state.loaded);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const treeListRef = useRef<HTMLUListElement>(null);
  const { root, id } = state;
  return (
    <Tag id={id}>
      {renderFileTreePanel({
        fileDirectory: {
          childrenByDir: root && loaded ? { [root]: [] } : {},
          loadErrorsByDir: root && error ? { [root]: error } : {},
          refreshRoot: async () => { setError(undefined); setLoaded(true); },
        },
        fileOpening: { handleSelectFile: async (node) => select(node) },
        fileTreeRendering: {
          renderTree: (path, depth) => state.emptyTree ? null : (
            <li className="px-2 py-1 typography-meta" data-testid={`${id}-tree-child`}>{`${path} · ${depth}`}</li>
          ),
          treeListRef,
        },
        operations: { handleOpenDialog: () => {} },
        scope: { currentDirectory: fileTreePanelCurrentDirectory, root, treeEnabled: state.enabled },
        search: { ...fileTreePanelSearch(state, query), searchQuery: query, setSearchQuery, searchInputRef },
        tabs: { selectedFile },
        uploads: { canUpload: state.canUpload ?? false, isUploading: state.uploading ?? false, pickFiles: () => {} },
        memoryKey: id,
        memoryReady: true,
        t,
      })}
    </Tag>
  );
}

function tagControls(root: HTMLElement) {
  for (const state of fileTreePanelCases(new URLSearchParams(location.search).get("case") ?? undefined)) {
    const { id } = state;
    const section = root.querySelector(`[data-testid="${id}"]`);
    const toolbar = section?.firstElementChild;
    toolbar?.querySelector("input")?.setAttribute("data-testid", `${id}-search`);
    const clear = toolbar?.querySelector("input")?.parentElement?.querySelector("button");
    clear?.setAttribute("data-testid", `${id}-clear`);
    const buttons = [...(toolbar?.querySelectorAll("button") ?? [])].filter((button) => button !== clear);
    const actions = ["new-file", "new-folder", ...(state.canUpload ? ["upload"] : []), "gitignored", "refresh"];
    actions.forEach((action, index) => buttons[index]?.setAttribute("data-testid", `${id}-${action}`));
    const list = section?.querySelector("ul");
    list?.setAttribute("data-testid", `${id}-list`);
    const rows = [...(list?.querySelectorAll(":scope > li") ?? [])];
    const error = rows[0]?.querySelector("button") && rows[0].classList.contains("flex-col");
    if (error) {
      rows[0]?.setAttribute("data-testid", `${id}-error`);
      rows[0]?.querySelector("button")?.setAttribute("data-testid", `${id}-retry`);
    } else {
      rows.forEach((row, index) => row.querySelector("button")?.setAttribute("data-testid", `${id}-result-${index}`));
      const row = rows[0];
      if (rows.length === 1 && row && !row.querySelector("button") && !row.hasAttribute("data-testid")) {
        const status = row.querySelector("svg") ? "searching" : toolbar?.querySelector("input")?.value.trim() ? "empty" : "loading";
        row.setAttribute("data-testid", `${id}-${status}`);
      }
    }
  }
}

export function RenderFileTreePanelFixture() {
  const [states] = useState(() => {
    const next = fileTreePanelCases(new URLSearchParams(location.search).get("case") ?? undefined);
    setFilesViewShowGitignored(next.some(({ showGitignored }) => showGitignored === true), { persist: false });
    return next;
  });
  return (
    <I18nProvider>
      <Tagger apply={tagControls} />
      <div className="flex items-start bg-background text-foreground">
        {fileTreePanelColumns(states).map((column, index) => (
          <div key={index}>
            {column.map((state) => (
              <div
                key={state.id}
                data-testid={`${state.id}-frame`}
                dir={state.direction}
                style={{ width: state.width, height: state.height }}
                ref={(frame) => frame?.style.setProperty("--oc-ui-start", state.direction === "rtl" ? "right" : "left")}
              >
                <FixturePanel state={state} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
