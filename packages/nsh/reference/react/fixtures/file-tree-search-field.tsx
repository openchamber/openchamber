import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { DirectionProvider } from "@base-ui/react/direction-provider";

import { FileTreeSearchField } from "@/components/layout/sidebarFilesTree/FileTreeSearchField";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import { fileTreeSearchFieldLocale, fileTreeSearchFieldStates } from "../../../src/ui/file-tree-search-field.states";
import { PortalsInFixture } from "./portals";

function FieldCase({ state }: { state: (typeof fileTreeSearchFieldStates)[number] }) {
  const { t } = useI18n();
  const [mode, setMode] = useState(state.searchMode);
  const [regex, setRegex] = useState(state.regexSearch);
  const [query, setQuery] = useState(state.searchQuery);
  const inputRef = useRef<HTMLInputElement>(null);
  const frame = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const field = frame.current?.firstElementChild;
    if (!field) return;

    const apply = () => {
      const tag = (element: Element | null | undefined, part: string) => {
        element?.setAttribute("data-testid", `${state.id}${part ? `-${part}` : ""}`);
      };

      tag(field, "");
      tag(inputRef.current, "input");
      const trigger = field.querySelector('[data-slot="dropdown-menu-trigger"]');
      const regexButton = field.querySelector("button[aria-pressed]");
      const clear = [...field.querySelectorAll("button")].find((button) => button.getAttribute("aria-label") === t("sidebarFilesTree.search.clearAria"));
      tag(trigger, "mode");
      tag(regexButton, "regex");
      tag(clear, "clear");

      const menuId = trigger?.getAttribute("aria-controls");
      const menu = menuId ? document.getElementById(menuId) : null;
      if (menu) {
        const [names, contents] = menu.querySelectorAll('[role="menuitemradio"]');
        tag(names, "names");
        tag(contents, "contents");
      }

      const anchor = field.querySelector('[data-slot="tooltip-trigger"][data-popup-open]');
      if (anchor) {
        const popup = document.querySelector<HTMLElement>('[data-slot="tooltip-content"][data-open]');
        if (popup) {
          tag(popup, anchor === regexButton ? "regex-hint" : anchor === clear ? "clear-hint" : "mode-hint");
        }
      }
    };

    const observer = new MutationObserver(apply);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-controls", "data-open", "data-popup-open"] });
    apply();
    return () => observer.disconnect();
  }, [state.id, t]);

  return (
    <div ref={frame} dir={state.direction} data-testid={`${state.id}-frame`} style={{ display: "flex", width: state.width, height: 28 }}>
      <DirectionProvider direction={state.direction}>
        <FileTreeSearchField
          canSearchContents={state.canSearchContents}
          contentSearchActive={state.canSearchContents && mode === "contents"}
          searchMode={mode}
          regexSearch={regex}
          searchQuery={query}
          inputRef={inputRef}
          onSearchModeChange={setMode}
          onToggleRegex={() => setRegex((previous) => !previous)}
          onSearchQueryChange={setQuery}
        />
      </DirectionProvider>
    </div>
  );
}

export function FileTreeSearchFieldFixture() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void useI18nStore.getState().setLocale(fileTreeSearchFieldLocale).then(setReady);
  }, []);
  if (!ready) return null;
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <PortalsInFixture />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {fileTreeSearchFieldStates.map((state) => <FieldCase key={state.id} state={state} />)}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
