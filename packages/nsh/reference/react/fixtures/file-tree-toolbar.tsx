import { DirectionProvider } from "@base-ui/react/direction-provider";
import { useLayoutEffect, useState } from "react";

import { FileTreeToolbar } from "@/components/layout/sidebarFilesTree/FileTreeToolbar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { getFilesViewShowGitignored } from "@/lib/filesViewShowGitignored";
import { I18nProvider } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/de";
import { useI18nStore } from "@/lib/i18n/store";

import { fileTreeToolbarLocale, fileTreeToolbarStates } from "../../../src/ui/file-tree-toolbar.states";
import { Tagger } from "./tag";

const addItemKeys = [
  ["new-file", "sidebarFilesTree.menu.newFile"],
  ["new-folder", "sidebarFilesTree.menu.newFolder"],
  ["upload", "sidebarFilesTree.menu.uploadFiles"],
] as const;

function tagToolbar(root: HTMLElement) {
  for (const { id } of fileTreeToolbarStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    frame?.firstElementChild?.setAttribute("data-testid", id);
    frame?.querySelector("[data-toolbar-group] button")?.setAttribute("data-testid", `${id}-add`);
    frame?.querySelector("[data-toolbar-more] button")?.setAttribute("data-testid", "toolbar-more");
    for (const item of frame?.querySelectorAll('[data-slot="dropdown-menu-item"]') ?? []) {
      const match = addItemKeys.find(([, key]) => item.textContent?.trim() === dict[key]);
      if (match) item.setAttribute("data-testid", `${id}-${match[0]}`);
    }
  }
}

export function FileTreeToolbarFixture() {
  const [showGitignored, setShowGitignored] = useState<boolean>();
  useLayoutEffect(() => {
    useI18nStore.setState({ locale: fileTreeToolbarLocale, dictionary: dict });
    const syncPreference = () => setShowGitignored(getFilesViewShowGitignored());
    window.addEventListener("files-view-show-gitignored-change", syncPreference);
    return () => window.removeEventListener("files-view-show-gitignored-change", syncPreference);
  }, []);

  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300}>
        <div className="flex flex-col items-start gap-3 py-4 ps-60 pe-4">
          {fileTreeToolbarStates.map(({ id, width, direction, props }) => (
            <div key={id} data-testid={`${id}-frame`} data-slot="dialog-content" dir={direction}
              className="flex flex-col items-end" style={{ width }}>
              <DirectionProvider direction={direction}>
                <FileTreeToolbar
                  {...props}
                  showGitignored={showGitignored ?? props.showGitignored}
                  onOpenDialog={() => undefined}
                  onPickFiles={() => undefined}
                  onRefresh={() => undefined}
                  onCollapseAll={() => undefined}
                />
              </DirectionProvider>
            </div>
          ))}
          <Tagger apply={tagToolbar} />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
