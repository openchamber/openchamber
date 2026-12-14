import { useLayoutEffect, useState } from "react";
import { Popover } from "@base-ui/react/popover";

import { Icon } from "@/components/icon/Icon";
import { KnowledgeSearchBar } from "@/components/session/project-context/KnowledgeSearchBar";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";

import {
  knowledgeSearchBarNothingFound,
  knowledgeSearchBarStates,
  type KnowledgeSearchBarState,
} from "../../../src/ui/knowledge-search-bar.states";
import { Tagger } from "./tag";

function tagBars(root: HTMLElement) {
  for (const frame of root.querySelectorAll<HTMLElement>("[data-search-case]")) {
    const id = frame.dataset.searchCase;
    const bar = frame.querySelector('[role="search"]');
    bar?.setAttribute("data-testid", `${id}`);
    bar?.querySelector("input")?.setAttribute("data-testid", `${id}-input`);
    bar?.querySelector(":scope > svg")?.setAttribute("data-testid", `${id}-icon`);
    bar?.querySelector('[role="status"]')?.setAttribute("data-testid", `${id}-status`);
    bar?.querySelector("button")?.setAttribute("data-testid", `${id}-close`);
    bar?.querySelector("button > svg")?.setAttribute("data-testid", `${id}-close-icon`);
  }
}

function TooltipIds() {
  useLayoutEffect(() => {
    const tag = () => {
      const fixture = document.getElementById("fixture");
      if (!fixture) return;
      for (const trigger of fixture.querySelectorAll<HTMLButtonElement>('[data-slot="tooltip-trigger"][aria-describedby]')) {
        const describedBy = trigger.getAttribute("aria-describedby");
        const frame = trigger.closest<HTMLElement>("[data-search-case]");
        if (!describedBy || !frame) continue;
        document.getElementById(describedBy)?.setAttribute("data-testid", `${frame.dataset.searchCase}-tooltip`);
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-describedby"] });
    tag();
    return () => observer.disconnect();
  }, []);
  return null;
}

function SearchCase({ state }: { state: KnowledgeSearchBarState }) {
  const { t } = useI18n();
  const { id, width, direction } = state;
  const [query, setQuery] = useState(state.query);
  const [open, setOpen] = useState(state.initiallyOpen !== false);
  const [focusRequest, setFocusRequest] = useState(0);
  const placeholder = state.placeholder ?? t("rightSidebar.contextNotesTodo.search.placeholderInProject", { project: state.project });

  return (
    <div data-search-case={id} data-testid={`${id}-frame`} dir={direction} style={{ width, minHeight: 38, display: "flex", alignItems: "center" }}>
      {open ? (
        <KnowledgeSearchBar
          query={query}
          placeholder={placeholder}
          nothingFound={knowledgeSearchBarNothingFound(query)}
          focusRequest={focusRequest}
          onQueryChange={setQuery}
          onClose={() => {
            setQuery("");
            setOpen(false);
          }}
        />
      ) : (
        <Button
          data-testid={`${id}-open`}
          type="button"
          size="icon"
          variant="ghost"
          aria-label={placeholder}
          onClick={() => {
            setFocusRequest((previous) => previous + 1);
            setOpen(true);
          }}
        >
          <Icon name="search" />
        </Button>
      )}
    </div>
  );
}

export function KnowledgeSearchBarFixture() {
  const selected = new URLSearchParams(location.search).get("case");
  const states = selected ? knowledgeSearchBarStates.filter(({ id }) => id === selected) : knowledgeSearchBarStates;
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <Tagger apply={tagBars} />
        <TooltipIds />
        <Popover.Root>
          <Popover.Portal keepMounted container={document.getElementById("fixture")}>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 36, padding: "16px 16px 48px" }}>
              {states.map((state) => <SearchCase key={state.id} state={state} />)}
            </div>
          </Popover.Portal>
        </Popover.Root>
      </TooltipProvider>
    </I18nProvider>
  );
}
