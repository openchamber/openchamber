import { FileTreeFallbackList } from "@/components/layout/sidebarFilesTree/FileTreeFallbackList";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { fileTreeFallbackListStates } from "../../../src/ui/file-tree-fallback-list.states";
import { Tag, Tagger } from "./tag";

const tagParts = (root: HTMLElement) => {
  for (const { id, props } of fileTreeFallbackListStates) {
    const unit = root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    if (!unit) continue;
    const tag = (element: Element | null | undefined, part: string) => {
      if (element && element.getAttribute("data-testid") !== `${id}-${part}`) element.setAttribute("data-testid", `${id}-${part}`);
    };
    const first = unit.firstElementChild;
    if (props.contentSearchActive && props.contentSearch.status !== "idle") tag(first, "content");
    else if (props.searching) tag(first, "searching");
    else if (props.isSearchActive && props.searchResults.length === 0) tag(first, "empty");
    else if (props.searchResults.length > 0) unit.querySelectorAll(":scope > li > button").forEach((row, index) => tag(row, `result-${index}`));
    else if (props.rootLoadError) {
      tag(first, "error");
      tag(first?.querySelector("button"), "refresh");
    } else if (first) tag(first, "loading");
  }
};

export function FileTreeFallbackListFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagParts} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {fileTreeFallbackListStates.map(({ id, width, direction, props }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
              <Tag id={id}>
                <FileTreeFallbackList
                  {...props}
                  openedMatch={null}
                  onOpenMatch={async () => {}}
                  onMatchDragStart={() => undefined}
                  onMatchDragEnd={() => undefined}
                  onOpenFile={async () => {}}
                  onRefreshRoot={async () => {}}
                />
              </Tag>
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
